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
 * Solo queue drafting is switched off for now (the owner will bring it back). Off, its stats aren't loaded, so
 * every game is Pro draft, and the Start screen, Leaderboard and Data panel don't offer or mention it.
 * Set to true to bring it all back; nothing else was removed.
 */
export const SOLOQ_ENABLED = false;

export async function loadStats(): Promise<LoadedStats> {
  const res = await fetch("/stats.json");
  if (!res.ok) throw new Error(await res.text());
  const pro = (await res.json()) as StatsFile;

  if (!SOLOQ_ENABLED) return { pro };
  // Solo queue is optional: published data first, then the copy bundled in the build, else none.
  try {
    const soloq = await loadPublishedSoloq();
    if (soloq) return { pro, soloq, soloqOrigin: "published" };
  } catch (e) {
    console.warn("published solo queue stats unavailable, using the bundled copy:", (e as Error).message);
  }
  try {
    const soloq = await fetchJson<StatsFile>("/stats-soloq.json");
    return { pro, soloq, soloqOrigin: "bundled" };
  } catch {
    return { pro };
  }
}

/** Patches with enough games to be fun (random patch per run). */
export const playablePatches = (s: StatsFile, minGames = 30) => s.patches.filter((p) => (s.gamesByPatch[p] ?? 0) >= minGames);
