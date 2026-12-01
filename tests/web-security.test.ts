import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { request } from "node:http";

const mocks = vi.hoisted(() => ({ writeConfig: vi.fn(), collect: vi.fn() }));
vi.mock("../src/config.js", () => ({ readConfig: () => ({}), writeConfig: mocks.writeConfig }));
vi.mock("../src/index.js", () => ({ VERSION: "test", AREAS: ["website", "seo"], reverseEngineer: mocks.collect }));
vi.mock("../src/engines.js", () => ({ detectEngines: async () => [{ id: "none", available: true }], writeReport: vi.fn() }));
vi.mock("../src/runs.js", () => ({ listRuns: async () => [], loadReport: vi.fn(), loadRun: vi.fn(), saveReport: vi.fn(), saveRun: vi.fn() }));

import { createWebServer } from "../src/web/server.js";

const server = createWebServer();
let port: number;
let origin: string;
function call(path: string, method = "GET", headers: Record<string, string> = {}, body?: string) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, method, headers }, res => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: data }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected loopback TCP server");
  port = address.port;
  origin = `http://127.0.0.1:${port}`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())); });

describe("local web boundary", () => {
  it("serves local scripts with a CSP that refuses inline or CDN JavaScript", async () => {
    const page = await call("/");
    expect(page.status).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("script-src 'self';");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(page.body).not.toMatch(/<script[^>]*src="https?:/);
    expect(page.body).not.toMatch(/<script>/);
    expect(page.body).not.toContain("fonts.googleapis.com");
    for (const asset of ["app", "marked", "purify"]) {
      const result = await call(`/assets/${asset}.js`);
      expect(result.status).toBe(200);
      expect(result.headers["content-type"]).toContain("javascript");
      expect(result.body.length).toBeGreaterThan(100);
    }
    expect((await call("/assets/../../package.json")).status).toBe(404);
  });

  it("rejects foreign hosts, cross-site reads and writes without exact HTTP origin", async () => {
    expect((await call("/api/status", "GET", { host: `attacker.example:${port}` })).status).toBe(403);
    expect((await call("/api/status", "GET", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    for (const value of [undefined, "null", "https://evil.example", origin.replace("http:", "https:"), `${origin}/`]) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (value) headers.origin = value;
      expect((await call("/api/settings", "POST", headers, '{"scrapecreatorsKey":"test-only"}')).status).toBe(403);
    }
    expect(mocks.writeConfig).not.toHaveBeenCalled();
  });

  it("accepts only JSON writes from its own origin and never returns saved keys", async () => {
    expect((await call("/api/settings", "POST", { origin, "content-type": "text/plain" }, "{}")).status).toBe(415);
    const response = await call("/api/settings", "POST", { origin, "content-type": "application/json" }, '{"scrapecreatorsKey":"test-only"}');
    expect(response.status).toBe(200);
    expect(mocks.writeConfig).toHaveBeenCalledWith({ scrapecreatorsKey: "test-only" });
    expect(response.body).not.toContain("test-only");
  });

  it("rejects removed agent engines and malformed options before collection", async () => {
    for (const input of [
      { engine: "codex" }, { engine: "claude-code" },
      { engine: "none", model: "--execute" },
      { engine: "none", only: "seo" },
      { engine: "none", handles: { x: {} } },
    ]) {
      const result = await call("/api/runs", "POST", { origin, "content-type": "application/json" }, JSON.stringify({ url: "example.com", ...input }));
      expect(result.status).toBe(400);
    }
    expect(mocks.collect).not.toHaveBeenCalled();
  });
});
