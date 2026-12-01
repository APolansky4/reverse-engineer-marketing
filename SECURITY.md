# Security of this standalone fork

This fork is for occasional, explicitly requested public marketing research. It is not installed into a normal agent environment. Start it through `npm run rem -- …` from the reviewed checkout.

## Isolation and credentials

`scripts/rem.mjs` starts a fresh Node child with an allowlisted environment, a project-local home and working directory, and private `.local` directories. It drops ambient keys, proxies, Node injection settings and agent variables from the child. Direct CLI execution fails closed; setup and MCP entry points are disabled. The launcher itself runs as local Node code, so the parent shell/Node installation must be trusted.

Only explicitly selected credential files inside `.local` are loaded. The file must be a small regular file with owner-only permissions; symlink and hard-link credentials are rejected. Only the scraping/API key, model and validated request budget fields are accepted. The web UI can save a scraping key in this checkout's `.local/config/config.json` (mode 600). It reports key presence without returning the key. That saved key persists until cleared in the UI. Cache, reports and configuration use contained paths and private files.

No logged-in coding agent is invoked or probed. The optional Anthropic writer requires an explicit project API key and a deliberate API choice/`--ai`; it has no tools. Its endpoint is fixed, automatic retries are disabled, and HTTP redirects are rejected. Research data leaves the machine for the selected providers; local operation is not offline privacy. Model output remains untrusted and may be inaccurate or manipulated by source text.

## Network collection

The shared transport permits HTTP(S), rejects URL credentials, blocks non-public literal addresses, validates **all** DNS answers, and pins a validated address for each connection while retaining the original hostname for Host/TLS validation. Every redirect is checked again; HTTPS downgrades and credential-bearing cross-origin redirects fail closed. Scrape Creators uses this same transport and returns generic failures rather than echoed upstream error text.

Response limits count bytes during streaming for both text and JSON, and one deadline covers DNS, connection and body. Requests ask for identity encoding and reject compressed responses. This intentionally conservative policy can make some sites unavailable, including sites with mixed public/private DNS or special-purpose IP addresses. Such failures become unknowns. There is no attempt to bypass authentication or execute target-page JavaScript.

## Local web app

The server listens only on 127.0.0.1. It verifies Host and exact Origin, rejects cross-site requests, and requires same-origin JSON for writes. Only one collection job can run at a time. Local programs running as the same user are outside this protection boundary.

The Cancel report button appears only during model writing. To stop collection, press Ctrl+C in the server terminal; closing the browser does not stop it. Requests already submitted may still incur provider charges.

Browser libraries are exact-version npm dependencies served by explicit local asset routes. No CDN scripts or remote fonts load. CSP disallows inline JavaScript, framing and embedded objects. Reports are sanitized with DOMPurify, with images, media, forms, SVG and inline styles removed. This protects the report view; a downloaded Markdown file needs an equally safe renderer elsewhere.

External evidence media is disabled initially and enabled only by a visible checkbox. Enabling it or opening source links contacts external sites, exposing normal network/browser metadata. Report links can be misleading even when they use HTTP(S); review the destination. Saved research and credentials are local plaintext protected by filesystem permissions, not encryption.

## Dependencies and limits

Direct dependencies are exact versions and the npm lockfile is committed. Install with `npm ci --ignore-scripts`; no global setup is needed. Review dependency changes and re-run audit and verification. A clean advisory audit is not proof that a dependency is free of vulnerabilities.

The application is not an operating-system sandbox. Filesystem helpers prevent ordinary path escapes and static symlink/hard-link attacks; they do not defend against another malicious process with the same OS account racing filesystem changes. The Node process retains its user's OS authority. Do not run it with administrator privileges or expose the server through a tunnel/reverse proxy. Use a separate account/VM for hostile inputs. No existing personal credentials are needed for the demo or evidence-only use.

Structural report checks do not validate claims against their cited evidence. Long ad duration does not prove conversions, profitability, or causal impact. Prompt-injection instructions are treated as untrusted data, and the absence of model tools limits their operational impact; it cannot guarantee accurate prose.

## Reporting issues

Report vulnerabilities privately to the fork owner. Preserve a minimal reproduction without real credentials or private research data. Upstream remains independently maintained; this fork does not automatically execute upstream updates.
