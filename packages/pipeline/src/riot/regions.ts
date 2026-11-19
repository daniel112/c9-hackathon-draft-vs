/**
 * Riot API routing. league-v4 is called on the platform host (e.g. na1.api.riotgames.com),
 * match-v5 on the regional host (e.g. americas.api.riotgames.com).
 * Platform list as of 2026; check developer.riotgames.com if a region is missing.
 */
export const PLATFORMS = {
  na1: "americas",
  br1: "americas",
  la1: "americas",
  la2: "americas",
  euw1: "europe",
  eun1: "europe",
  tr1: "europe",
  ru: "europe",
  me1: "europe",
  kr: "asia",
  jp1: "asia",
  oc1: "sea",
  sg2: "sea",
  tw2: "sea",
  vn2: "sea",
} as const;

export type Platform = keyof typeof PLATFORMS;
export type RegionalRoute = (typeof PLATFORMS)[Platform];

/** Friendly names players use → platform id. */
const ALIASES: Record<string, Platform> = {
  na: "na1",
  br: "br1",
  lan: "la1",
  las: "la2",
  euw: "euw1",
  eune: "eun1",
  tr: "tr1",
  me: "me1",
  jp: "jp1",
  oce: "oc1",
  sg: "sg2",
  sea: "sg2",
  tw: "tw2",
  vn: "vn2",
};

export function resolvePlatform(input: string): Platform {
  const k = input.trim().toLowerCase();
  if (k in PLATFORMS) return k as Platform;
  const alias = ALIASES[k];
  if (alias) return alias;
  const names = [...Object.keys(ALIASES), ...Object.keys(PLATFORMS)].sort().join(", ");
  throw new Error(`Unknown region "${input}". Use one of: ${names}`);
}

export const regionalRoute = (p: Platform): RegionalRoute => PLATFORMS[p];
