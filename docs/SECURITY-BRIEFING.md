# Security hardening briefing — 2026-12-01

The fork is configured for isolated, on-demand use. It keeps research data and credentials in this checkout, defaults to evidence-only output, and disables normal-agent integration. Original source baseline: `5b78198b2578997412853ab0858b10670fa74984`. Reviewed source: `security/isolated-use`, approved for fast-forward delivery to this fork’s `main`; review/release status is recorded below.

## Changes and decisions

- Removed logged-in Claude/Codex subprocess writers and disabled setup/MCP startup. A narrow project launcher is easier to audit than trying to sanitize a full personal coding-agent configuration. Tool-free Anthropic API generation remains explicit and optional.
- Added an allowlisted child environment, dedicated home/cwd, explicit owner-only credential files, and private contained storage. Global agent and REM configuration is not consulted.
- Replaced URL-string-only fetching with per-hop DNS validation, IP pinning, reserved-address rejection, streamed byte caps and one request deadline. Scrape Creators shares that path. Compressed responses deliberately fail closed rather than adding decompression complexity.
- Pinned direct dependencies and updated the lockfile; served pinned browser assets locally; moved JavaScript into a local asset so CSP can forbid inline scripts. External evidence media is off by default.
- Enforced exact same-origin JSON writes, rejected removed engines before collection, and limited the UI to one active research run.
- Marked scraped material untrusted, clarified structural validation, and replaced the unsupported “60 days proves a winner” instruction with a longevity observation.

## Evidence

On Node 24.14.1, `npm run verify` passed: TypeScript checks, 48 tests across five suites, offline recorded-fixture eval (all six structural checks), and build. Installation used `--ignore-scripts`; the dependency audit reported zero known vulnerabilities after updates. Full verification output is retained locally in `.local/verification/verify.log`.

The tests exercise private/mixed DNS answers, connection pinning, redirect credentials, byte limits, timeouts, safe cache writes, environment scrubbing, credential selection, local path/link protections, disabled agent/setup paths, web origin/CSP boundaries, and tool-free API configuration. External API responses and model calls are mocked. The fixture eval checks a historical report against structural rules; it does not evaluate new model behavior or prove the report true.

Independent read-only review: approved after one correction round, with no unresolved blocking findings. The reviewer independently ran all 48 tests and reran six affected report/web tests after correction. The correction removed an implicit server-side model fallback and made cancellation controls accurately apply only to model writing. The final full verification passed again.

Built CLI smoke passed: direct launch, setup and MCP startup refuse to run; isolated doctor reports no keys. The browser demo rendered the recorded report and its evidence drawer, loaded three local scripts and no images, reported no console errors, and defaulted to evidence-only with API writing unavailable. The server was stopped. Details remain in `.local/verification/cli-smoke.log` and `browser-smoke.md`.

No paid data/model calls, live competitor research, global agent registration, deployment or scheduled job occurred. Live providers and real external DNS/TLS compatibility remain untested; network tests use mocked transport. User acceptance is not inferred from review or source delivery.

## Boundaries and rollback

This is configuration/credential isolation, not a VM or OS sandbox. Node retains the launching user's OS permissions. The network policy may reject sites that compress despite identity requests or use special-purpose addresses. Public sources can be incomplete or wrong; report prose remains untrusted.

Source delivery to the fork is separate from deployment and user acceptance. There is no hosting or background service. To inspect the pre-hardening version, create a separate checkout at the baseline commit; preserve current source and `.local` data. No automatic update or destructive rollback is installed.

See [SECURITY.md](../SECURITY.md) for the threat boundary and [LEARNING.md](LEARNING.md) for the code map. Review and final verification completed by 23:35 UTC, approximately 16 minutes into the two-hour budget (104 minutes remaining). Execution stops after source delivery and project-record handoff; no successor work is scheduled. Final commit and delivery time are recorded in the canonical project status. To try the already-built checkout, run `npm run rem -- demo`, open the printed local URL, and stop it with Ctrl+C.
