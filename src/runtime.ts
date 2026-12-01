import { chmodSync, closeSync, constants, existsSync, fchmodSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const LOCAL_DIR = join(PROJECT_ROOT, ".local");
export const CONFIG_DIR = join(LOCAL_DIR, "config");
export const CACHE_DIR = join(LOCAL_DIR, "cache");
export const REPORTS_DIR = join(LOCAL_DIR, "reports");

/** Keep generated files inside this checkout, including when a path contains symlinks. */
export function assertLocalPath(path: string): string {
  const full = resolve(path);
  const tail = relative(LOCAL_DIR, full);
  if (isAbsolute(tail) || tail === ".." || tail.startsWith(`..${sep}`)) throw new Error("Runtime files must stay inside this checkout's .local directory");
  let current = LOCAL_DIR;
  for (const part of ["", ...tail.split(sep).filter(Boolean)]) {
    if (part) current = join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error("Symlinks are not allowed in runtime paths");
  }
  return full;
}

export function ensurePrivateDir(path: string): void {
  const full = assertLocalPath(path);
  mkdirSync(full, { recursive: true, mode: 0o700 });
  chmodSync(full, 0o700);
}

export function writePrivateFile(path: string, body: string): void {
  const full = assertLocalPath(path);
  ensurePrivateDir(dirname(full));
  const fd = openSync(full, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try {
    if (!fstatSync(fd).isFile() || fstatSync(fd).nlink !== 1) throw new Error("Runtime output must be an unlinked regular file");
    // Truncate only after checking hard links, so a linked user file cannot be overwritten.
    ftruncateSync(fd, 0);
    writeFileSync(fd, body);
    fchmodSync(fd, 0o600);
  } finally {
    closeSync(fd);
  }
}

export function readPrivateFile(path: string): string {
  const fd = openSync(assertLocalPath(path), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isFile() || fstatSync(fd).nlink !== 1) throw new Error("Runtime input must be an unlinked regular file");
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}
