import type { StatsFile } from "@draft-vs/shared";

/** Where a draft's numbers come from. */
export type DataSource = "pro" | "soloq";

/** Where the solo queue stats were loaded from this time. */
export type SoloqOrigin = "published" | "bundled";

export interface LoadedStats {
  pro: StatsFile;
  /** undefined when no solo queue stats are available */
  soloq?: StatsFile;
  soloqOrigin?: SoloqOrigin;
  /** solo queue stats blended into Pro draft lane matchups (half weight); loaded even while Solo queue mode is off */
  soloqLanes?: StatsFile;
}

const SOLOQ_URL = import.meta.env.VITE_SOLOQ_URL;
const SOLOQ_REGION = import.meta.env.VITE_SOLOQ_REGION ?? "na1";
/** Don't hold up the start screen if the data site is slow or the Wi-Fi is down. */
const REMOTE_TIMEOUT_MS = 5000;

interface Manifest {
  version: 1;
  regions: Record<string, { file: string; generatedAt: string; games: number }>;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), REMOTE_TIMEOUT_MS);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(`${r.status} ${url}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Latest published solo queue stats (Firebase Hosting "data" site, see `npm run publish-soloq`):
 * the manifest is always re-checked, the versioned stats file is cached by the browser.
 */
async function loadPublishedSoloq(): Promise<StatsFile | undefined> {
  if (!SOLOQ_URL) return undefined;
  const base = SOLOQ_URL.endsWith("/") ? SOLOQ_URL : `${SOLOQ_URL}/`;
  const manifest = await fetchJson<Manifest>(`${base}manifest.json`, { cache: "no-cache" });
  const entry = manifest.regions[SOLOQ_REGION];
  if (!entry) throw new Error(`region ${SOLOQ_REGION} not in manifest`);
  const stats = await fetchJson<StatsFile>(`${base}${entry.file}`);
  if (stats.source !== "soloq") throw new Error("published file is not solo queue stats");
  return stats;
}

/**
 * Solo queue drafting is switched off for now (the owner will bring it back). Off, its stats are still loaded for
 * Pro draft lane matchups, but every game is Pro draft, and the Start screen, Leaderboard and Data panel don't offer or mention it.
 * Set to true to bring it all back; nothing else was removed.
 */
export const SOLOQ_ENABLED = false;

export async function loadStats(): Promise<LoadedStats> {
  const res = await fetch("/stats.json");
  if (!res.ok) throw new Error(await res.text());
  const pro = (await res.json()) as StatsFile;

  // Solo queue stats are always loaded, Solo queue mode or not: Pro draft lane matchups count their games (half
  // weight). The published copy first (updated by `npm run publish-soloq`, no redeploy), then the bundled one.
  const found = await loadSoloq();
  if (!found) return { pro };
  const { soloq, origin } = found;
  return SOLOQ_ENABLED ? { pro, soloq, soloqOrigin: origin, soloqLanes: soloq } : { pro, soloqLanes: soloq };
}

async function loadSoloq(): Promise<{ soloq: StatsFile; origin: SoloqOrigin } | undefined> {
  try {
    const soloq = await loadPublishedSoloq();
    if (soloq) return { soloq, origin: "published" };
  } catch (e) {
    console.warn("published solo queue stats unavailable, using the bundled copy:", (e as Error).message);
  }
  try {
    return { soloq: await fetchJson<StatsFile>("/stats-soloq.json"), origin: "bundled" };
  } catch {
    return undefined;
  }
}

/** Patches with enough games to be fun (random patch per run). */
export const playablePatches = (s: StatsFile, minGames = 30) => s.patches.filter((p) => (s.gamesByPatch[p] ?? 0) >= minGames);
