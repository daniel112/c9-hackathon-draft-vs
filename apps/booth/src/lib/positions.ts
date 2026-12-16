import type { PositionsFile } from "@draft-vs/shared";

let cached: Promise<PositionsFile | undefined> | undefined;

/** Minimap data (GRID positions). Loaded once, on first use; undefined if not built. */
export function loadPositions(): Promise<PositionsFile | undefined> {
  cached ??= fetch("/positions.json")
    .then(async (r) => (r.ok && r.headers.get("content-type")?.includes("json") ? ((await r.json()) as PositionsFile) : undefined))
    .catch(() => undefined);
  return cached;
}
