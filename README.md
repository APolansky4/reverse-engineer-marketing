# REM — isolated marketing research

A standalone, on-demand fork of [DansUGC’s Reverse Engineer Marketing](https://github.com/dansugc/reverse-engineer-marketing), based on commit `5b78198b2578997412853ab0858b10670fa74984`. It collects public evidence of a company’s marketing and optionally turns it into a cited report.

This fork keeps its settings, credentials, cache and reports inside the checkout. It does not install a skill or MCP server, borrow logged-in Claude/Codex accounts, or schedule background work. Evidence-only is the default. The package is private to prevent accidental npm publication.

## Start when needed

Requires Node 22.18 or newer; Node 24 is recommended (`.nvmrc`). From this checkout:

```sh
npm ci --ignore-scripts
npm run build
npm run rem -- demo
```

Open the localhost URL printed in the terminal. The demo uses bundled evidence and a recorded report; it makes no collection or model calls. External images/videos stay off until you explicitly enable them. Stop the server with Ctrl+C.

For a fresh public-data run when you choose a target:

```sh
npm run rem -- example.com
npm run rem -- web
npm run rem -- doctor
```

The first command writes evidence and Markdown to `.local/reports/`. The web app stores runs in `.local/cache/runs/`. No server starts automatically when you install, build or open the repository. `setup` and `mcp` fail closed; use this checkout directly rather than upstream `npx` commands.

To stop collection, press Ctrl+C in the server terminal. Closing the page does not stop requests; the UI's Cancel report button only cancels model writing. Requests already submitted may still incur charges.

## Optional paid sources and reports

Without credentials, the website, tracking-tag, sitemap, archive, public app-store and Hacker News collectors can run. A Scrape Creators key enables advertising/social sources; starting a collection with that key can consume credits. The default request budget is 50; provider pricing is separate and a request count is not a dollar cap.

Keep credentials in an owner-only file inside `.local`, explicitly selected for a launch:

```sh
# Create this file in your editor; copy only fields you intend to enable.
# .local/credentials.env:
# SCRAPECREATORS_API_KEY=...
# ANTHROPIC_API_KEY=...
# REM_MAX_CREDITS=10

chmod 600 .local/credentials.env
npm run rem -- --credentials .local/credentials.env doctor
```

Keys in your shell, ordinary `.env`, normal agent configuration, or home-directory REM installation are ignored. A Scrape Creators key entered in this app is saved only in `.local/config/config.json` and is reused on later launches of this checkout; clear it in the app to disable paid data again.

To explicitly request a paid AI report after configuring a key:

```sh
npm run rem -- --credentials .local/credentials.env example.com --ai
```

The API writer sends collected evidence to Anthropic. It has no shell, file, browser or MCP tools. No subscription writer is available. Evidence-only avoids that model call but still contacts public data sources, and a configured scraping key still enables paid collection. No paid calls were made during hardening verification.

## How it works

A website/app link leads to homepage and key-page discovery, followed by public-data collectors. Observations receive evidence IDs; fixed rules produce the channel scorecard. The versioned `harness/` supplies report instructions, templates and channel playbooks. An optional tool-free model call interprets that evidence.

Reports distinguish observations, interpretations and unknowns. Citation validation checks structure and ID existence, not truth or profitability. A long-running ad is an observation worth investigating, not a proven winner. The bundled demo is historical upstream output and can contain the old stronger wording.

The retained source `src/mcp.ts` is upstream reference code, not an enabled entry point. The bundled skill remains in the repository and is explicitly invoked only; it contains no package-download or registration fallback.

## Verify and understand

```sh
npm run verify
npm audit --package-lock-only --ignore-scripts
```

Tests use mocked external transports and disposable local fixtures. The eval replays recorded data; live paid eval is disabled.

Read [SECURITY.md](SECURITY.md) for the threat model and limitations, [the hardening briefing](docs/SECURITY-BRIEFING.md) for changes/checks, and [the learning guide](docs/LEARNING.md) for where to edit behavior.

This is configuration and credential isolation, **not an OS sandbox**. Node still runs with your user permissions. Use a separate OS account or VM when researching intentionally hostile targets. Avoid automatic upstream updates; review changes before applying them.

## Attribution

Original project by DansUGC, MIT licensed. Original evidence fixtures and example report are retained with their attribution. This fork does not verify competitors’ private analytics, conversion rates, revenue or profitability. Study public strategies and create your own material; source links remain available for manual review.
