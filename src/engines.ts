// Report generation is deliberately separate from logged-in coding agents.
import { synthesize } from "./analyze/synthesize.js";
import type { EvidenceBundle } from "./index.js";

export type EngineId = "anthropic-api" | "none";

export interface EngineInfo {
  id: EngineId;
  label: string;
  available: boolean;
  detail: string;
}

export async function detectEngines(): Promise<EngineInfo[]> {
  const api = Boolean(process.env.ANTHROPIC_API_KEY);
  return [
    { id: "none", label: "Evidence only", available: true, detail: "no AI, raw evidence report" },
    { id: "anthropic-api", label: "Anthropic API", available: api, detail: api ? "Explicit project key · billed per token" : "load a project credential file to enable" },
  ];
}

export interface WriteOptions {
  model?: string;
  onText?: (delta: string) => void;
  onStatus?: (msg: string) => void;
  signal?: AbortSignal;
}

export async function writeReport(engine: EngineId, bundle: EvidenceBundle, opts: WriteOptions = {}): Promise<{ markdown: string; model?: string }> {
  if (opts.model && !/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,80}$/.test(opts.model)) throw new Error("Invalid model name");
  if (engine !== "anthropic-api") throw new Error(`Engine ${engine} is disabled or does not write reports`);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Load an explicit project Anthropic API key to write a report");
  const res = await synthesize(bundle, { model: opts.model, onText: opts.onText, signal: opts.signal });
  return { markdown: res.markdown, model: res.model };
}
