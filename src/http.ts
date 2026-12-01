import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { join } from "node:path";
import { CACHE_DIR, readPrivateFile, writePrivateFile } from "./runtime.js";

const UA =
  process.env.REM_USER_AGENT ||
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";

export interface FetchedPage {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
}

// Conservative public-only policy based on the IANA special-purpose registries.
// Block whole protocol-assignment ranges, including their few public exceptions.
const blockedV4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockedV4.addSubnet(address, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [address, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const)
  blockedV6.addSubnet(address, prefix, "ipv6");

function assertPublicAddress(address: string): void {
  const family = isIP(address);
  const publicAddress = family === 4
    ? !blockedV4.check(address, "ipv4")
    : family === 6 && globalV6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
  if (!publicAddress) throw new Error(`Blocked non-public address: ${address}`);
}

/** Syntactic gate; the transport also checks DNS answers before each connection. */
export function assertPublicUrl(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`Blocked non-http URL: ${u.protocol}`);
  if (u.username || u.password) throw new Error("URL credentials are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (!host.includes(".") && !isIP(host)))
    throw new Error(`Blocked private host: ${host}`);
  if (isIP(host)) assertPublicAddress(host);
  return u;
}

interface FetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  maxBytes?: number;
}

interface HttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

async function publicAddress(url: URL, signal: AbortSignal): Promise<{ address: string; family: number }> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return { address: host, family: isIP(host) };
  signal.throwIfAborted();
  const addresses = await new Promise<LookupAddress[]>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    lookup(host, { all: true, verbatim: true }).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  signal.throwIfAborted();
  if (!addresses.length) throw new Error(`No addresses for ${host}`);
  // Reject a mixed response too: fallback must never choose an unchecked address.
  for (const answer of addresses) assertPublicAddress(answer.address);
  return addresses[0]!;
}

function requestOnce(url: URL, address: { address: string; family: number }, headers: Record<string, string>, maxBytes: number, signal: AbortSignal): Promise<HttpResponse> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(url, {
      method: "GET", headers, signal,
      agent: false, family: address.family,
      // Keep the original hostname for Host/TLS validation, but never resolve it again.
      lookup: (_host, _options, callback) => callback(null, address.address, address.family),
    }, res => {
      const status = res.statusCode ?? 0;
      res.on("error", reject);
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        resolve({ status, headers: res.headers, body: "" });
        return;
      }
      const encoding = res.headers["content-encoding"];
      if (encoding && encoding.toLowerCase() !== "identity") {
        res.destroy(new Error("Compressed responses are not accepted"));
        return;
      }
      const length = Number(res.headers["content-length"]);
      if (Number.isFinite(length) && length > maxBytes) {
        res.destroy(new Error(`Response exceeds ${maxBytes} bytes`));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxBytes) res.destroy(new Error(`Response exceeds ${maxBytes} bytes`));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks, bytes).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function safeFetch(raw: string, opts: FetchOptions): Promise<HttpResponse & { finalUrl: string }> {
  const maxBytes = opts.maxBytes ?? 3_000_000;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
    throw new Error("Response limit and timeout must be positive integers");
  const headers: Record<string, string> = { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml,*/*;q=0.8" };
  for (const [name, value] of Object.entries(opts.headers ?? {})) {
    const key = name.toLowerCase();
    if (["host", "connection", "content-length", "transfer-encoding"].includes(key)) throw new Error(`Header override not allowed: ${key}`);
    headers[key] = value;
  }
  headers["accept-encoding"] = "identity";
  const carriesCredentials = Object.keys(headers).some(key => !["user-agent", "accept", "accept-language", "accept-encoding"].includes(key));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new Error("Request timed out")), timeoutMs);
  try {
    let current = assertPublicUrl(raw);
    for (let hop = 0; hop < 6; hop++) {
      const address = await publicAddress(current, abort.signal);
      const res = await requestOnce(current, address, headers, maxBytes, abort.signal);
      const location = res.status >= 300 && res.status < 400 ? res.headers.location : undefined;
      if (!location) return { ...res, finalUrl: current.href };
      const next = assertPublicUrl(new URL(location, current).href);
      if (current.protocol === "https:" && next.protocol !== "https:") throw new Error("HTTPS downgrade redirect blocked");
      if (carriesCredentials && next.origin !== current.origin) throw new Error("Cross-origin credential redirect blocked");
      current = next;
    }
    throw new Error("Too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const res = await safeFetch(url, opts);
  return { url, finalUrl: res.finalUrl, status: res.status, contentType: res.headers["content-type"] ?? "", body: res.body };
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<{ status: number; json: T | null }> {
  const res = await safeFetch(url, { ...opts, timeoutMs: opts.timeoutMs ?? 20_000, headers: { accept: "application/json", ...opts.headers } });
  let json: T | null = null;
  try { json = JSON.parse(res.body) as T; } catch { /* Preserve the existing invalid-JSON result. */ }
  return { status: res.status, json };
}

// Small disk cache so agents re-calling tools don't re-spend paid API credits.
const TTL_MS = Number(process.env.REM_CACHE_TTL_HOURS ?? 24) * 3_600_000;

export async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (process.env.REM_NO_CACHE) return fn();
  const file = join(CACHE_DIR, `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`);
  try {
    const raw = JSON.parse(readPrivateFile(file)) as { at: number; value: T };
    if (Date.now() - raw.at < TTL_MS) return raw.value;
  } catch {
    // miss
  }
  const value = await fn();
  try {
    writePrivateFile(file, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // cache is best-effort
  }
  return value;
}

export function clip(s: unknown, n = 400): string {
  const t = typeof s === "string" ? s : s == null ? "" : String(s);
  const flat = t.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
}

export function median(xs: number[]): number | null {
  const v = xs.filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : Math.round((v[m - 1]! + v[m]!) / 2);
}

/** Posts per week across a set of unix-second timestamps. */
export function perWeek(unixSeconds: number[]): number | null {
  const t = unixSeconds.filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (t.length < 2) return null;
  const spanDays = Math.max(1, (t[t.length - 1]! - t[0]!) / 86_400);
  return Math.round((t.length / spanDays) * 7 * 10) / 10;
}

export function daysAgo(unixSeconds: number): number {
  return Math.round((Date.now() / 1000 - unixSeconds) / 86_400);
}
