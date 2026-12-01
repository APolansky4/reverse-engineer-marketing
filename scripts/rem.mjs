#!/usr/bin/env node
// The child gets only project credentials and project-local writable directories.
import { spawn } from 'node:child_process';
import { chmodSync, constants, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const local = join(root, '.local');
const args = process.argv.slice(2);

function confined(path) {
  const full = resolve(root, path);
  const tail = relative(local, full);
  if (isAbsolute(tail) || tail === '..' || tail.startsWith(`..${sep}`)) throw new Error('Credentials and runtime files must stay inside this checkout\'s .local directory');
  let current = local;
  for (const part of ['', ...tail.split(sep).filter(Boolean)]) {
    if (part) current = join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error('Symlinks are not allowed in runtime paths');
  }
  return full;
}

try {
  process.umask(0o077);
  let credentials;
  if (args[0] === '--credentials') {
    args.shift();
    credentials = args.shift();
    if (!credentials) throw new Error('--credentials requires a file inside .local');
  }
  const dirs = Object.fromEntries(['home', 'config', 'cache', 'tmp', 'work', 'reports'].map(name => [name, confined(join(local, name))]));
  confined(local);
  mkdirSync(local, { recursive: true, mode: 0o700 });
  chmodSync(local, 0o700);
  for (const path of Object.values(dirs)) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    chmodSync(path, 0o700);
  }
  const env = {
    HOME: dirs.home,
    USERPROFILE: dirs.home,
    XDG_CONFIG_HOME: dirs.config,
    XDG_CACHE_HOME: dirs.cache,
    TMPDIR: dirs.tmp,
    TMP: dirs.tmp,
    TEMP: dirs.tmp,
    REM_ISOLATED: '1',
    REM_CONFIG_DIR: dirs.config,
    REM_CACHE_DIR: dirs.cache,
    LANG: 'en_US.UTF-8',
    PATH: dirname(process.execPath),
  };
  // Node uses SystemRoot to locate Windows networking/system libraries; it carries no user configuration.
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (credentials) {
    const fd = openSync(confined(credentials), constants.O_RDONLY | constants.O_NOFOLLOW);
    let values;
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.nlink !== 1 || info.size > 64_000) throw new Error('Credentials must be a small, unlinked regular file');
      if (process.platform !== 'win32' && (info.mode & 0o077)) throw new Error('Credentials must have owner-only permissions (chmod 600)');
      values = parseEnv(readFileSync(fd, 'utf8'));
    } finally {
      closeSync(fd);
    }
    for (const key of ['SCRAPECREATORS_API_KEY', 'ANTHROPIC_API_KEY', 'REM_MODEL']) {
      if (values[key]) env[key] = values[key];
    }
    if (values.REM_MAX_CREDITS !== undefined) {
      if (!/^\d+$/.test(values.REM_MAX_CREDITS) || Number(values.REM_MAX_CREDITS) > 500) throw new Error('REM_MAX_CREDITS must be an integer from 0 to 500');
      env.REM_MAX_CREDITS = values.REM_MAX_CREDITS;
    }
  }
  const cli = join(root, 'dist', 'cli.js');
  if (!existsSync(cli)) throw new Error('Build this checkout first with npm run build, then run npm run rem -- <command>');
  const child = spawn(process.execPath, [cli, ...args], { cwd: dirs.work, env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('error', err => { console.error(`REM could not start: ${err.message}`); process.exitCode = 1; });
  child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
} catch (err) {
  console.error(`REM could not start: ${err.message}`);
  process.exitCode = 1;
}
