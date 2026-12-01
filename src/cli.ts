#!/usr/bin/env node
import { isAbsolute, join, resolve, sep } from "node:path";
import { synthesize } from "./analyze/synthesize.js";
import { applyConfig } from "./config.js";
import { AREAS, reverseEngineer, VERSION, type Area } from "./index.js";
import { renderMarkdown } from "./report/markdown.js";
import { validateReport } from "./report/validate.js";
import { LOCAL_DIR, REPORTS_DIR, writePrivateFile } from "./runtime.js";

const HELP = `reverse-engineer-marketing v${VERSION}

Reverse engineer any company's marketing from one link.

Usage
  rem <url>                 website, App Store or Google Play link (evidence only)
  rem web                   serve the standalone local web app
  rem doctor                show which sources your keys unlock
  rem diff <domain>         what changed since the previous run (or: rem diff <runA> <runB>)
  rem demo                  open a recorded Cal AI teardown in the web app — no keys needed

Options
  --ai                      explicitly request a paid Anthropic API report
  --no-ai                   evidence only (the default)
  --json                    print the evidence bundle as JSON to stdout
  --out <dir>               folder within this checkout's .local/reports/
  --only <areas>            comma list: ${AREAS.join(",")}
  --handle <platform=name>  override a discovered handle, e.g. --handle tiktok=notionhq
  --model <id>              Claude model for the report (default claude-opus-5)
  --max-credits <n>         Scrape Creators budget per run (default 50)
  --port <n>                web app port (default 4321)
  -q, --quiet               no progress output

Launch: npm run rem -- [--credentials .local/credentials.env] <command>
Keys are loaded only from the explicitly selected project credential file or project web settings.
Agent setup, MCP registration, and logged-in agent report writers are disabled.`;

async function main(argv: string[]): Promise<number> {
  if (process.env.REM_ISOLATED !== "1" || process.env.HOME !== join(LOCAL_DIR, "home") || process.cwd() !== join(LOCAL_DIR, "work")) {
    throw new Error("Use npm run rem -- <command> from this checkout to launch with an isolated environment");
  }
  process.umask(0o077);
  applyConfig();
  const args = parseArgs(argv);
  const cmd = args._[0];
  if (!cmd || args.help) {
    console.log(HELP);
    return cmd ? 0 : 1;
  }
  if (args.version) {
    console.log(VERSION);
    return 0;
  }
  if (cmd === "mcp") {
    throw new Error("MCP is disabled in this standalone fork; use the local CLI or web app");
  }
  if (cmd === "web") {
    const { startWeb } = await import("./web/server.js");
    const url = await startWeb(Number(args.port ?? 4321));
    console.log(`REM is running at ${url}  (Ctrl+C to stop)`);
    return -1;
  }
  if (cmd === "doctor") return doctor();
  if (cmd === "setup") {
    const { setup } = await import("./setup.js");
    return setup();
  }
  if (cmd === "diff") return diff(args._.slice(1), Boolean(args.json));
  if (cmd === "demo") return demo(Number(args.port ?? 4321));

  const log = args.quiet || args.json ? () => {} : (m: string) => console.error(m);
  const only = args.only ? (String(args.only).split(",").map(s => s.trim()) as Area[]) : undefined;
  const bad = only?.filter(a => !AREAS.includes(a));
  if (bad?.length) throw new Error(`Unknown area(s): ${bad.join(", ")}. Use: ${AREAS.join(", ")}`);
  const handles = Object.fromEntries(([] as string[]).concat(args.handle ?? []).map(h => h.split("=") as [string, string]).filter(([k, v]) => k && v));

  if (args.ai && args["no-ai"]) throw new Error("Choose either --ai or --no-ai");
  if (args.ai && !process.env.ANTHROPIC_API_KEY) throw new Error("--ai requires an explicitly loaded project Anthropic API key");
  const maxCredits = args["max-credits"] === undefined ? undefined : Number(args["max-credits"]);
  if (maxCredits !== undefined && (!Number.isInteger(maxCredits) || maxCredits < 0 || maxCredits > 500)) throw new Error("--max-credits must be an integer from 0 to 500");
  if (args.out && (isAbsolute(args.out) || String(args.out).split(/[\\/]/).includes(".."))) throw new Error("--out must be a relative folder within .local/reports");
  const t0 = Date.now();
  const bundle = await reverseEngineer(cmd, { only, handles, maxCredits, log });
  log(`✓ ${bundle.evidence.length} evidence items, ${bundle.unknowns.length} unknowns in ${((Date.now() - t0) / 1000).toFixed(1)}s${bundle.credits.scrapecreators != null ? ` (${bundle.credits.scrapecreators} credits)` : ""}`);

  if (args.json) {
    process.stdout.write(`${JSON.stringify(bundle, null, 2)}\n`);
    return 0;
  }

  let narrative: string | undefined;
  if (args.ai) {
    if (process.env.ANTHROPIC_API_KEY) {
      log("→ writing strategy report with Claude…");
      try {
        const res = await synthesize(bundle, { model: args.model });
        narrative = res.markdown;
        const v = validateReport(narrative, bundle);
        log(`✓ report by ${res.model} (${res.usage.output} output tokens) · validation ${Math.round(v.score * 100)}%${v.ok ? "" : ` — ${v.checks.filter(c => !c.ok).map(c => `${c.name}: ${c.detail}`).join("; ")}`}`);
      } catch (err) {
        log(`! synthesis failed: ${err instanceof Error ? err.message : err} — writing evidence report instead`);
      }
    }
  }

  const dir = resolve(REPORTS_DIR, args.out ?? `${(bundle.target.domain ?? bundle.brand).replace(/[^a-z0-9.-]/gi, "_")}-${bundle.generatedAt.slice(0, 10)}`);
  if (!dir.startsWith(`${REPORTS_DIR}${sep}`)) throw new Error("--out must name a folder within .local/reports");
  writePrivateFile(join(dir, "evidence.json"), JSON.stringify(bundle, null, 2));
  writePrivateFile(join(dir, "report.md"), renderMarkdown(bundle, { narrative }));
  console.log(join(dir, "report.md"));
  log("\nNeed UGC creatives to run what you just found? → https://dansugc.com/?utm_source=rem&utm_medium=cli&utm_campaign=reverse-engineer-marketing");
  return 0;
}

function doctor(): number {
  const sc = Boolean(process.env.SCRAPECREATORS_API_KEY || process.env.SCRAPE_CREATORS_API_KEY);
  const ai = Boolean(process.env.ANTHROPIC_API_KEY);
  const row = (ok: boolean, name: string, what: string) => console.log(`${ok ? "✓" : "·"} ${name.padEnd(24)} ${what}`);
  console.log(`reverse-engineer-marketing v${VERSION} · node ${process.version}\n`);
  row(true, "free sources", "website, pixels + GTM, SEO/sitemaps, AI-crawler stance, Wayback history, App Store/Play, Hacker News");
  row(sc, "SCRAPECREATORS_API_KEY", sc ? "Meta/Google/LinkedIn ad libraries, TikTok/IG/YouTube/X/LinkedIn stats, founders, Reddit, Product Hunt" : "not set — paid/social/founders become manual-check links (https://scrapecreators.com)");
  row(ai, "ANTHROPIC_API_KEY", ai ? `written strategy report (${process.env.REM_MODEL ?? "claude-opus-5"})` : "not set — evidence only; use a project key and --ai for a paid report");
  return 0;
}

async function diff(refs: string[], asJson: boolean): Promise<number> {
  const { diffRuns, renderDiff } = await import("./report/diff.js");
  const { resolveRun, runsForDomain, loadRun } = await import("./runs.js");
  let a, b;
  if (refs.length === 1) {
    const runs = await runsForDomain(refs[0]!);
    if (runs.length < 2) throw new Error(`Need two saved runs of ${refs[0]} to diff (found ${runs.length}). Run \`rem ${refs[0]}\` again later.`);
    [b, a] = [await loadRun(runs[0]!.id), await loadRun(runs[1]!.id)];
  } else if (refs.length === 2) {
    [a, b] = [await resolveRun(refs[0]!), await resolveRun(refs[1]!)];
  } else throw new Error("usage: rem diff <domain>  |  rem diff <runA> <runB>");
  const d = diffRuns(a, b);
  console.log(asJson ? JSON.stringify(d, null, 2) : renderDiff(d));
  return 0;
}

/** Keyless demo: load the bundled Cal AI run (evidence + written report) and open it in the web app. */
async function demo(port: number): Promise<number> {
  const { readFile } = await import("node:fs/promises");
  const { fileURLToPath } = await import("node:url");
  const { dirname } = await import("node:path");
  const { saveReport, RUNS_DIR } = await import("./runs.js");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "examples");
  const bundle = JSON.parse(await readFile(join(root, "calai.app.evidence.json"), "utf8"));
  const report = (await readFile(join(root, "calai.app.md"), "utf8")).split(/\n---\n\n## Evidence/)[0]!;
  const id = "demo-calai.app";
  writePrivateFile(join(RUNS_DIR, `${id}.json`), JSON.stringify(bundle, null, 2));
  await saveReport(id, report, { engine: "recorded", model: "recorded upstream example" });
  console.log(`Demo run saved (no keys used): ${id}`);
  const { startWeb } = await import("./web/server.js");
  const url = await startWeb(port);
  console.log(`Open ${url}/#/run/${id}  (Ctrl+C to stop)`);
  return -1;
}

interface Args {
  _: string[];
  [k: string]: any;
}

function parseArgs(argv: string[]): Args {
  const out: Args = { _: [] };
  const flags = new Set(["ai", "no-ai", "json", "quiet", "help", "version", "no-open", "yes", "dry-run"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-q") out.quiet = true;
    else if (a === "-h") out.help = true;
    else if (a === "-v") out.version = true;
    else if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split(/=(.*)/s) as [string, string | undefined];
      if (flags.has(k)) out[k] = true;
      else {
        const v = inline ?? argv[++i];
        if (v === undefined) throw new Error(`--${k} needs a value`);
        out[k] = k === "handle" ? [...(out.handle ?? []), v] : v;
      }
    } else out._.push(a);
  }
  return out;
}

main(process.argv.slice(2)).then(
  code => {
    if (code >= 0) process.exitCode = code;
  },
  err => {
    console.error(`error: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  },
);
