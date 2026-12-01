# Isolated marketing research — security work order

Approved 2026-12-01: fork the project, address the reviewed security issues, and keep it separate from the owner's normal agent setup. Intended use is occasional, explicitly requested competitor research, without scheduled activity.

Baseline: upstream `5b78198b2578997412853ab0858b10670fa74984`, clean clone. Candidate branch: `security/isolated-use`. No workflows, deployment hooks, or running service were found in this new checkout. Publishing commits to this fork is source delivery only; no package publication or deployment is authorized.

Execution follows Personal Agent Charter v1.1. Start 2026-12-01 23:19 UTC; deadline 2026-12-02 01:19 UTC (two hours including reviews). Correction rounds used: 1. Independent review found an implicit server-side model fallback; it was removed and regression assertions added. Coordinator integrates; delegated ownership is separated by files. No retained hands-on exercise blocks implementation.

## Acceptance

1. A project-local launch command starts from a dedicated environment/data directory without reading the normal agent configuration, invoking logged-in agents, or registering a skill/MCP server. Setup and unpinned package execution paths are disabled. Evidence-only is the default; paid calls are never exercised in verification.
2. Public network requests resolve and validate all addresses, pin the approved address for the connection, revalidate redirects, and enforce response byte limits during streaming. Private/reserved destinations and cross-origin credential redirects are rejected. Regression tests use fake DNS/transport, not internal networks.
3. Web dependencies are exact-version local assets, with a restrictive CSP and no remote font/script loading. Model report sanitization remains intact. External evidence media is opt-in. Local API writes require an appropriate same-origin JSON request; the service remains loopback-only.
4. Update vulnerable dependencies, pin direct dependencies, retain lockfile integrity, and obtain a clean dependency audit or document an individually reviewed remaining advisory. Installation scripts are disabled.
5. Treat scraped text as untrusted data. Describe ad longevity as a hypothesis, not proof; explain structural validation limits. Revise the bundled skill for explicit, local-only invocation without installation side effects.
6. Typecheck, unit/security tests, recorded-fixture eval, build, and an isolated local smoke test pass. An independent read-only reviewer inspects the integrated diff and evidence before main is updated.

## Boundaries and recovery

No global installation, changes to normal agent configurations, paid collection, live model calls, production deployment, schedules, or unrelated refactoring. Preserve existing files and history. Tests may clean only their fresh disposable sandbox. No full operating-system sandbox is claimed: project isolation limits configuration/environment exposure, while Node still runs with the launching user's OS permissions. A VM/container remains appropriate for adversarial inputs.

Recover by returning to the recorded upstream commit in a separate checkout; never discard user changes or rewrite shared history. Completion requires a concise security briefing, learning guide, and canonical project status recording the on-demand/later scope.

## Final review and verification

Independent read-only reviewer approved source delivery after correction round 1, with no unresolved blocking findings. Final typecheck, 48 tests, recorded eval and build pass; dependency audit reports zero known vulnerabilities. Built CLI and local browser demo checks pass. Review completed by 23:35 UTC, within the original deadline. Live providers and paid model behavior were not exercised. Source delivery is distinct from deployment and user acceptance.
