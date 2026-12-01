// This fork stays standalone. No global agent configuration is inspected or changed.
export async function setup(): Promise<number> {
  throw new Error("Agent setup is disabled in this isolated fork. Use npm run rem -- demo or npm run rem -- web from this checkout.");
}
