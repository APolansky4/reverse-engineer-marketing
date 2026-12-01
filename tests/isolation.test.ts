import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { detectEngines, writeReport } from "../src/engines.js";
import { setup } from "../src/setup.js";

const sandboxes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  // Every path comes from this test's mkdtemp; no real checkout/config directory is removed.
  for (const dir of sandboxes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rem-isolation-test-")));
  sandboxes.push(dir);
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "dist"));
  copyFileSync(fileURLToPath(new URL("../scripts/rem.mjs", import.meta.url)), join(dir, "scripts", "rem.mjs"));
  writeFileSync(join(dir, "dist", "cli.js"), 'console.log(JSON.stringify({ env: process.env, cwd: process.cwd(), args: process.argv.slice(2) }))');
  return dir;
}

function launch(dir: string, args: string[] = [], overrides: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [join(dir, "scripts", "rem.mjs"), ...args], {
    cwd: dir,
    env: { ...process.env, ...overrides },
    encoding: "utf8",
    timeout: 5000,
  });
}

describe("isolated launcher", () => {
  it("drops ambient secrets, agents, proxy and Node settings and confines the child", () => {
    const dir = fixture();
    writeFileSync(join(dir, ".env"), "ANTHROPIC_API_KEY=ambient-file-key\n");
    const result = launch(dir, ["doctor"], {
      ANTHROPIC_API_KEY: "ambient-anthropic", OPENAI_API_KEY: "ambient-openai", SCRAPECREATORS_API_KEY: "ambient-scraper",
      ANTHROPIC_BASE_URL: "https://untrusted.invalid", HTTPS_PROXY: "http://proxy.invalid", NODE_OPTIONS: "--trace-warnings",
      CODEX_HOME: "/normal-agent", REM_CACHE_DIR: "/normal-cache", REM_CONFIG_DIR: "/normal-config", REM_HARNESS_DIR: "/normal-harness",
    });
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(data.args).toEqual(["doctor"]);
    expect(data.cwd).toBe(join(dir, ".local", "work"));
    expect(data.env.HOME).toBe(join(dir, ".local", "home"));
    expect(data.env.REM_CACHE_DIR).toBe(join(dir, ".local", "cache"));
    for (const name of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "SCRAPECREATORS_API_KEY", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "NODE_OPTIONS", "CODEX_HOME", "REM_HARNESS_DIR"]) expect(data.env[name]).toBeUndefined();
    expect(statSync(join(dir, ".local")).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, ".local", "home")).mode & 0o777).toBe(0o700);
  });

  it("loads only explicitly selected project credential fields", () => {
    const dir = fixture();
    mkdirSync(join(dir, ".local"));
    const credentials = join(dir, ".local", "credentials.env");
    writeFileSync(credentials, "ANTHROPIC_API_KEY=project-anthropic\nSCRAPECREATORS_API_KEY=project-scraper\nREM_MAX_CREDITS=0\nOPENAI_API_KEY=unrelated\nNODE_OPTIONS=--bad-option\nANTHROPIC_BASE_URL=https://untrusted.invalid\n", { mode: 0o600 });
    const result = launch(dir, ["--credentials", ".local/credentials.env", "doctor"]);
    expect(result.status, result.stderr).toBe(0);
    const { env, args } = JSON.parse(result.stdout);
    expect(env.ANTHROPIC_API_KEY).toBe("project-anthropic");
    expect(env.SCRAPECREATORS_API_KEY).toBe("project-scraper");
    expect(env.REM_MAX_CREDITS).toBe("0");
    expect(args).toEqual(["doctor"]);
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(JSON.parse(launch(dir, ["doctor"]).stdout).env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("rejects outside credentials, permissive credential files and symlink escapes", () => {
    const dir = fixture();
    expect(launch(dir, ["--credentials", "../outside.env", "doctor"]).status).toBe(1);
    const credentials = join(dir, ".local", "credentials.env");
    writeFileSync(credentials, "ANTHROPIC_API_KEY=project\n", { mode: 0o600 });
    chmodSync(credentials, 0o644);
    expect(launch(dir, ["--credentials", ".local/credentials.env", "doctor"]).stderr).toContain("owner-only");
    const other = fixture();
    const outside = join(other, "external");
    mkdirSync(outside);
    symlinkSync(outside, join(other, ".local"), "dir");
    expect(launch(other, ["doctor"]).stderr).toContain("Symlinks");
    expect(existsSync(join(outside, "home"))).toBe(false);
  });
});

describe("standalone report engines", () => {
  it("offers evidence first and never offers logged-in agent engines", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "explicit-project-key");
    const engines = await detectEngines();
    expect(engines.map(e => e.id)).toEqual(["none", "anthropic-api"]);
    expect(engines[0]?.available).toBe(true);
  });

  it("rejects obsolete engine requests and missing API credentials before report generation", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    // A legacy HTTP caller can still send this string even though it is no longer a valid EngineId.
    // @ts-expect-error Checking the runtime boundary for an obsolete external value.
    await expect(writeReport("codex", {})).rejects.toThrow("disabled");
    // @ts-expect-error The bundle is deliberately absent: authorization must fail before it is read.
    await expect(writeReport("anthropic-api", {})).rejects.toThrow("explicit project");
  });

  it("rejects global setup instead of inspecting or modifying agent configuration", async () => {
    const dir = fixture();
    mkdirSync(join(dir, "normal-home"));
    const sentinel = join(dir, "normal-home", "config.json");
    writeFileSync(sentinel, "unchanged");
    vi.stubEnv("HOME", join(dir, "normal-home"));
    await expect(setup()).rejects.toThrow("disabled");
    expect(readFileSync(sentinel, "utf8")).toBe("unchanged");
  });
});

describe("project-local file storage", () => {
  it("confines reads/writes and refuses symlink and hardlink escapes without damaging their target", () => {
    const dir = fixture();
    copyFileSync(fileURLToPath(new URL("../src/runtime.ts", import.meta.url)), join(dir, "dist", "runtime.ts"));
    writeFileSync(join(dir, "dist", "cli.js"), `
      (async () => {
        const assert = require('node:assert/strict');
        const fs = require('node:fs');
        const path = require('node:path');
        const r = await import('./runtime.ts');
        const report = path.join(r.REPORTS_DIR, 'test', 'report.md');
        r.writePrivateFile(report, 'long old contents');
        r.writePrivateFile(report, 'new');
        assert.equal(r.readPrivateFile(report), 'new');
        assert.equal(fs.statSync(report).mode & 0o777, 0o600);
        assert.throws(() => r.writePrivateFile(path.join(r.PROJECT_ROOT, 'outside.txt'), 'bad'), /inside/);
        const outside = path.join(r.PROJECT_ROOT, 'preserved.txt');
        fs.writeFileSync(outside, 'preserve');
        fs.symlinkSync(outside, path.join(r.LOCAL_DIR, 'symlink.txt'));
        assert.throws(() => r.writePrivateFile(path.join(r.LOCAL_DIR, 'symlink.txt'), 'bad'), /Symlinks/);
        assert.throws(() => r.readPrivateFile(path.join(r.LOCAL_DIR, 'symlink.txt')), /Symlinks/);
        fs.linkSync(outside, path.join(r.LOCAL_DIR, 'hardlink.txt'));
        assert.throws(() => r.writePrivateFile(path.join(r.LOCAL_DIR, 'hardlink.txt'), 'bad'), /regular file/);
        assert.equal(fs.readFileSync(outside, 'utf8'), 'preserve');
        console.log('storage checks passed');
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `);
    const result = launch(dir);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("storage checks passed");
  });
});
