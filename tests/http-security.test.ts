import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const network = vi.hoisted(() => ({ lookup: vi.fn(), http: vi.fn(), https: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: network.lookup }));
vi.mock("node:http", () => ({ request: network.http }));
vi.mock("node:https", () => ({ request: network.https }));

import { assertPublicUrl, fetchJson, fetchText } from "../src/http.js";
import { ScrapeCreators } from "../src/sources/scrapecreators.js";

interface Reply {
  status?: number;
  headers?: Record<string, string>;
  chunks?: (string | Buffer)[];
  stall?: boolean;
}

let replies: Reply[];
let responses: (PassThrough & { headers: Record<string, string>; statusCode: number })[];

function request(_url: URL, opts: RequestOptions, callback: (response: IncomingMessage) => void): ClientRequest {
  const req = new EventEmitter() as ClientRequest;
  req.end = (() => {
    const reply = replies.shift();
    if (!reply) throw new Error("Unexpected network request in test");
    const res = Object.assign(new PassThrough(), { headers: reply.headers ?? {}, statusCode: reply.status ?? 200 });
    responses.push(res);
    opts.signal?.addEventListener("abort", () => {
      res.destroy();
      req.emit("error", opts.signal?.reason);
    }, { once: true });
    queueMicrotask(() => {
      callback(res as unknown as IncomingMessage);
      for (const chunk of reply.chunks ?? []) if (!res.destroyed) res.write(chunk);
      if (!reply.stall && !res.destroyed) res.end();
    });
    return req;
  }) as ClientRequest["end"];
  return req;
}

beforeEach(() => {
  vi.resetAllMocks();
  replies = [];
  responses = [];
  network.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  network.http.mockImplementation(request);
  network.https.mockImplementation(request);
  vi.stubEnv("REM_NO_CACHE", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("public-only HTTP transport", () => {
  it("rejects reserved, translated, encoded and local literal destinations", () => {
    const blocked = [
      "http://localhost./", "http://router.local/", "http://service.internal/", "http://intranet/",
      "http://127.1/", "http://0x7f000001/", "http://2130706433/", "http://0.1.2.3/",
      "http://100.64.0.1/", "http://192.0.0.1/", "http://192.0.2.1/", "http://198.19.0.1/",
      "http://198.51.100.1/", "http://203.0.113.1/", "http://224.0.0.1/", "http://240.0.0.1/",
      "http://[::ffff:127.0.0.1]/", "http://[::ffff:8.8.8.8]/", "http://[64:ff9b::a00:1]/",
      "http://[2002:7f00:1::]/", "http://[2001:db8::1]/", "http://[3fff::1]/", "http://[fc00::1]/",
      "http://[fe80::1]/", "http://[ff02::1]/", "http://[::1]/", "file:///etc/passwd",
      "https://user:password@example.com/",
    ];
    for (const url of blocked) expect(() => assertPublicUrl(url), url).toThrow();
    expect(assertPublicUrl("https://8.8.8.8/").hostname).toBe("8.8.8.8");
    expect(assertPublicUrl("https://[2606:4700:4700::1111]/").hostname).toBe("[2606:4700:4700::1111]");
  });

  it("rejects hostnames with any non-public DNS answer before opening a socket", async () => {
    for (const address of ["127.0.0.1", "169.254.169.254", "10.0.0.1", "::ffff:192.168.0.1", "fc00::1"]) {
      network.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address, family: address.includes(":") ? 6 : 4 }]);
      await expect(fetchText("https://attacker.example/")).rejects.toThrow("Blocked non-public address");
    }
    expect(network.http).not.toHaveBeenCalled();
    expect(network.https).not.toHaveBeenCalled();
  });

  it("pins the validated DNS answer while preserving the HTTPS hostname", async () => {
    replies.push({ chunks: ["hello"] });
    expect(await fetchText("https://example.com/page")).toMatchObject({ body: "hello", finalUrl: "https://example.com/page" });
    expect(network.lookup).toHaveBeenCalledExactlyOnceWith("example.com", { all: true, verbatim: true });
    const [url, opts] = network.https.mock.calls[0]!;
    expect(url.hostname).toBe("example.com");
    expect(opts).toMatchObject({ agent: false, family: 4 });
    const callback = vi.fn();
    opts.lookup("example.com", {}, callback);
    expect(callback).toHaveBeenCalledWith(null, "93.184.216.34", 4);
    expect(network.lookup).toHaveBeenCalledTimes(1);
  });

  it("resolves every redirect hop and blocks rebinding on the same hostname", async () => {
    network.lookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]).mockResolvedValueOnce([{ address: "10.0.0.1", family: 4 }]);
    replies.push({ status: 302, headers: { location: "/private" } });
    await expect(fetchText("https://example.com/start")).rejects.toThrow("Blocked non-public address");
    expect(network.https).toHaveBeenCalledTimes(1);
    expect(responses[0]!.destroyed).toBe(true);
  });

  it("follows public redirects but rejects URL credentials and HTTPS downgrade", async () => {
    replies.push({ status: 302, headers: { location: "https://www.example.com/end" } }, { chunks: ["done"] });
    expect(await fetchText("https://example.com/start")).toMatchObject({ finalUrl: "https://www.example.com/end", body: "done" });
    replies.push({ status: 302, headers: { location: "http://example.com/end" } });
    await expect(fetchText("https://example.com/start")).rejects.toThrow("HTTPS downgrade");
    replies.push({ status: 302, headers: { location: "https://user:password@example.com/end" } });
    await expect(fetchText("https://example.com/start")).rejects.toThrow("URL credentials");
    expect(network.http).not.toHaveBeenCalled();
  });

  it("never forwards credential headers to a different origin", async () => {
    replies.push({ status: 302, headers: { location: "https://other.example/collect" } });
    await expect(fetchJson("https://api.example/", { headers: { "X-API-Key": "test-only-secret" } })).rejects.toThrow("Cross-origin credential redirect");
    expect(network.https).toHaveBeenCalledTimes(1);
    replies.push({ status: 307, headers: { location: "/next" } }, { chunks: ['{"ok":true}'] });
    expect(await fetchJson("https://api.example/", { headers: { authorization: "Bearer test-only" } })).toEqual({ status: 200, json: { ok: true } });
  });

  it("enforces byte caps while streaming text and JSON, including multibyte UTF-8", async () => {
    replies.push({ chunks: ["éé", "é", "unread"] });
    await expect(fetchText("https://example.com/", { maxBytes: 4 })).rejects.toThrow("Response exceeds 4 bytes");
    expect(responses[0]!.destroyed).toBe(true);
    replies.push({ chunks: ['{"ok":', 'true}'] });
    await expect(fetchJson("https://api.example/", { maxBytes: 6 })).rejects.toThrow("Response exceeds 6 bytes");
    replies.push({ chunks: ["éé"] });
    expect((await fetchText("https://example.com/", { maxBytes: 4 })).body).toBe("éé");
  });

  it("rejects oversized declared lengths and compressed responses without buffering them", async () => {
    replies.push({ headers: { "content-length": "99999" }, chunks: ["tiny"] });
    await expect(fetchText("https://example.com/", { maxBytes: 5 })).rejects.toThrow("Response exceeds");
    replies.push({ headers: { "content-encoding": "gzip" }, chunks: [Buffer.from([1, 2, 3])] });
    await expect(fetchText("https://example.com/")).rejects.toThrow("Compressed responses");
    expect(network.https.mock.calls[1]![1].headers["accept-encoding"]).toBe("identity");
  });

  it("bounds stalled DNS and stalled response bodies with the overall timeout", async () => {
    network.lookup.mockImplementationOnce(() => new Promise(() => {}));
    await expect(fetchText("https://example.com/", { timeoutMs: 10 })).rejects.toThrow("Request timed out");
    expect(network.https).not.toHaveBeenCalled();
    replies.push({ chunks: ["start"], stall: true });
    await expect(fetchText("https://example.com/", { timeoutMs: 10 })).rejects.toThrow("Request timed out");
    expect(responses[0]!.destroyed).toBe(true);
  });

  it("caps redirect chains and preserves status and invalid JSON behavior", async () => {
    for (let i = 0; i < 6; i++) replies.push({ status: 302, headers: { location: `/hop-${i}` } });
    await expect(fetchText("https://example.com/start")).rejects.toThrow("Too many redirects");
    expect(network.https).toHaveBeenCalledTimes(6);
    replies.push({ status: 404, headers: { "content-type": "application/json" }, chunks: ["not json"] });
    expect(await fetchJson("https://api.example/")).toEqual({ status: 404, json: null });
  });

  it("keeps provider error bodies out of application errors", async () => {
    const sc = new ScrapeCreators("test-only-secret", 1);
    replies.push({ status: 401, chunks: ['{"message":"Invalid key: test-only-secret"}'] });
    await expect(sc.get("/v1/test", {})).rejects.toThrow(/^Scrape Creators request failed \(HTTP 401\)$/);
  });

  it("routes paid API calls through the same checks and preserves the request budget", async () => {
    const sc = new ScrapeCreators("test-only-secret", 1);
    replies.push({ status: 302, headers: { location: "https://other.example/steal" } });
    await expect(sc.get("/v1/test", {})).rejects.toThrow("Cross-origin credential redirect");
    expect(sc.spent).toBe(1);
    expect(network.https).toHaveBeenCalledTimes(1);
    await expect(sc.get("/v1/test", {})).rejects.toThrow("credit budget");
    expect(network.https).toHaveBeenCalledTimes(1);
  });
});
