import type { StatsFile } from "@draft-vs/shared";

export async function loadStats(): Promise<StatsFile> {
  const res = await fetch("/stats.json");
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as StatsFile;
}

/** Patches with enough games to be fun (random patch per run). */
export const playablePatches = (s: StatsFile, minGames = 30) => s.patches.filter((p) => (s.gamesByPatch[p] ?? 0) >= minGames);
