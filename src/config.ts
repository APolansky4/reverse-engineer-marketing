// Only this checkout's .local/config/config.json is used.
import { join } from "node:path";
import { CONFIG_DIR, readPrivateFile, writePrivateFile } from "./runtime.js";

const FILE = join(CONFIG_DIR, "config.json");

export interface UserConfig {
  scrapecreatorsKey?: string;
}

export function readConfig(): UserConfig {
  try {
    const value: unknown = JSON.parse(readPrivateFile(FILE));
    if (value && typeof value === "object" && "scrapecreatorsKey" in value && typeof value.scrapecreatorsKey === "string") return { scrapecreatorsKey: value.scrapecreatorsKey };
  } catch {
    // Missing or malformed config leaves paid collection disabled.
  }
  return {};
}

export function writeConfig(patch: UserConfig): UserConfig {
  const key = patch.scrapecreatorsKey?.trim();
  const next: UserConfig = key ? { scrapecreatorsKey: key } : {};
  writePrivateFile(FILE, JSON.stringify(next, null, 2));
  applyConfig(next, true);
  return next;
}

/** Explicit launch credentials win over this checkout's saved key. */
export function applyConfig(cfg = readConfig(), override = false): void {
  if (cfg.scrapecreatorsKey && (override || !process.env.SCRAPECREATORS_API_KEY)) process.env.SCRAPECREATORS_API_KEY = cfg.scrapecreatorsKey;
  if (override && !cfg.scrapecreatorsKey) delete process.env.SCRAPECREATORS_API_KEY;
}
