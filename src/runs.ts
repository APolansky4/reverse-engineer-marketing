// Saved runs (evidence bundle + optional report), shared by the MCP server and the web app.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { EvidenceBundle } from "./index.js";
import { CACHE_DIR, readPrivateFile, writePrivateFile } from "./runtime.js";

export const DATA_DIR = CACHE_DIR;
export const RUNS_DIR = join(DATA_DIR, "runs");

const safe = (id: string) => {
  if (!/^[a-z0-9][a-z0-9._-]{0,220}$/i.test(id)) throw new Error("Invalid run id");
  return id;
};

export function runId(bundle: EvidenceBundle): string {
  return `${(bundle.target.domain ?? bundle.brand).replace(/[^a-z0-9.-]/gi, "_")}-${bundle.generatedAt.replace(/[-:T]/g, "").slice(0, 12)}`;
}

export async function saveRun(bundle: EvidenceBundle): Promise<{ id: string; path: string }> {
  const id = runId(bundle);
  const path = join(RUNS_DIR, `${id}.json`);
  writePrivateFile(path, JSON.stringify(bundle, null, 2));
  return { id, path };
}

export async function saveReport(id: string, markdown: string, meta: { engine: string; model?: string }): Promise<void> {
  writePrivateFile(join(RUNS_DIR, `${safe(id)}.md`), markdown);
  writePrivateFile(join(RUNS_DIR, `${safe(id)}.meta.json`), JSON.stringify({ ...meta, at: new Date().toISOString() }));
}

export async function loadRun(id: string): Promise<EvidenceBundle> {
  try {
    return JSON.parse(readPrivateFile(join(RUNS_DIR, `${safe(id)}.json`))) as EvidenceBundle;
  } catch {
    throw new Error(`Unknown run "${id}"`);
  }
}

export async function loadReport(id: string): Promise<{ markdown: string; engine?: string; model?: string } | null> {
  try {
    const markdown = readPrivateFile(join(RUNS_DIR, `${safe(id)}.md`));
    const meta = JSON.parse(readPrivateFile(join(RUNS_DIR, `${safe(id)}.meta.json`)));
    return { markdown, ...meta };
  } catch {
    return null;
  }
}

export interface RunSummary {
  id: string;
  brand: string;
  domain?: string;
  at: string;
  evidence: number;
  hasReport: boolean;
  logo?: string;
}

export async function listRuns(limit = 50): Promise<RunSummary[]> {
  let files: string[];
  try {
    files = (await readdir(RUNS_DIR)).filter(f => f.endsWith(".json") && !f.endsWith(".meta.json"));
  } catch {
    return [];
  }
  const withTime = await Promise.all(files.map(async f => ({ f, t: (await stat(join(RUNS_DIR, f))).mtimeMs })));
  const recent = withTime.sort((a, b) => b.t - a.t).slice(0, limit);
  const out: RunSummary[] = [];
  for (const { f } of recent) {
    const id = f.slice(0, -5);
    try {
      const b = JSON.parse(readPrivateFile(join(RUNS_DIR, f))) as EvidenceBundle;
      const hasReport = await stat(join(RUNS_DIR, `${id}.md`)).then(() => true, () => false);
      out.push({ id, brand: b.brand, domain: b.target.domain, at: b.generatedAt, evidence: b.evidence.length, hasReport, logo: b.identity?.logo });
    } catch {
      // skip unreadable
    }
  }
  return out;
}

/** Saved runs for a domain, newest first (for `rem diff <domain>`). */
export async function runsForDomain(domain: string): Promise<RunSummary[]> {
  const d = domain.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  return (await listRuns(500)).filter(r => (r.domain ?? "").toLowerCase() === d).sort((a, b) => b.at.localeCompare(a.at));
}

/** A saved run id or a domain (latest run); arbitrary filesystem reads are not supported. */
export async function resolveRun(ref: string): Promise<EvidenceBundle> {
  if (ref.includes("/") || ref.includes("\\")) throw new Error("Use a saved run id or domain, not a file path");
  try {
    return await loadRun(ref);
  } catch {
    const latest = (await runsForDomain(ref))[0];
    if (!latest) throw new Error(`No saved run for "${ref}". Run \`rem ${ref}\` first.`);
    return loadRun(latest.id);
  }
}
