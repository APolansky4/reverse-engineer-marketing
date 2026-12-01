import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// src/web/page.ts and dist/web/page.js both sit two levels below the package root.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PAGE = readFileSync(join(root, "web", "index.html"), "utf8");

// Explicit routes only: never resolve a request path into the filesystem.
export const ASSETS = new Map([
  ["/assets/app.js", readFileSync(join(root, "web", "app.js"), "utf8")],
  ["/assets/marked.js", readFileSync(join(root, "node_modules", "marked", "lib", "marked.umd.js"), "utf8")],
  ["/assets/purify.js", readFileSync(join(root, "node_modules", "dompurify", "dist", "purify.min.js"), "utf8")],
]);
