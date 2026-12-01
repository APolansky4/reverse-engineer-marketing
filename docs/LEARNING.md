# Learning guide — isolated marketing research

Version: the security hardening candidate based on upstream `5b78198b2578997412853ab0858b10670fa74984`, 2026-12-01. Read the [briefing](SECURITY-BRIEFING.md) for the corresponding validation/release state.

## Follow one request

1. `npm run rem -- …` enters [`scripts/rem.mjs`](../scripts/rem.mjs). The launcher creates project directories and explicitly constructs a child environment. Its `env` object is an allowlist; new shell variables do not silently enter the child.
2. [`src/cli.ts`](../src/cli.ts) verifies the isolated launch and dispatches evidence collection, the local UI, or the recorded demo. `--ai` is a deliberate API choice. `setup` and `mcp` refuse to run.
3. [`src/index.ts`](../src/index.ts) collects website evidence, then runs the selected channel collectors. [`src/http.ts`](../src/http.ts) checks each destination and streams a bounded response. [`src/evidence.ts`](../src/evidence.ts) assigns evidence IDs and records unknowns.
4. [`src/analyze/scorecard.ts`](../src/analyze/scorecard.ts) applies fixed scoring rules. [`src/analyze/synthesize.ts`](../src/analyze/synthesize.ts), only when requested, sends the compact evidence bundle and harness instructions to a fixed Anthropic endpoint without tools.
5. [`src/runtime.ts`](../src/runtime.ts) and [`src/runs.ts`](../src/runs.ts) keep generated files inside `.local`. [`src/web/server.ts`](../src/web/server.ts) serves them locally; [`web/app.js`](../web/app.js) sanitizes model Markdown before display.

## Three boundaries worth understanding

The launcher passes a newly built environment rather than `{ ...process.env }`. Removing a few known key names misses new secrets; selecting only required fields avoids that default leak. The child still has OS permissions, so this is not equivalent to a separate user or container.

The network connection uses:

```ts
agent: false, family: address.family,
lookup: (_host, _options, callback) => callback(null, address.address, address.family),
```

DNS answers were validated before this point. The custom lookup keeps the connection on that approved IP while the original URL supplies Host/TLS identity. Checking DNS and then allowing an ordinary second lookup would leave a rebinding gap. Redirects need the same checks again.

The API writer specifies:

```ts
authToken: null,
baseURL: "https://api.anthropic.com",
maxRetries: 0,
```

It also rejects redirects. This avoids taking an alternate endpoint/token from the environment and avoids implicit repeat requests. No model tools are supplied: source text can still influence prose, but the model cannot ask this writer to read your files or execute commands.

## Where to make changes

| Change | Start here | Check |
|---|---|---|
| Allowed launch settings/credentials | `scripts/rem.mjs` | `tests/isolation.test.ts` |
| Network policy and response limits | `src/http.ts` | `tests/http-security.test.ts` |
| UI security and media defaults | `src/web/server.ts`, `web/app.js` | `tests/web-security.test.ts`, browser demo |
| Report model/request options | `src/analyze/synthesize.ts` | `tests/report-security.test.ts` |
| Marketing interpretation | `harness/` and its version manifest | Offline `npm run eval`, then human evidence review |
| New public data collector | `src/sources/`, then pipeline and scorecard | Recorded parser fixtures; no implicit paid calls |

## Optional safe exercise

Run `npm run rem -- doctor` to see which sources are enabled, then `npm run rem -- demo`. Open the printed local URL and click an evidence citation. Inspect the raw observation before accepting the report's conclusion. Leave external media disabled and stop the server with Ctrl+C when finished.

The demo is a saved historical example and does not collect fresh data. Its wording predates the hardened harness, so find an overconfident claim and rewrite it as an observation plus a hypothesis. No credentials or new collection are needed. Do not interpret a green structural check as proof that the cited evidence supports the claim.
