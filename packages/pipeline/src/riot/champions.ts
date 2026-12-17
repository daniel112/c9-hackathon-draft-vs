/**
 * Riot championId → GRID character_id, by champion name.
 *
 * Riot names come from Data Dragon (public, no key). GRID ids come from the data repo's
 * meta/characters.csv, or from generated/stats.json if the data repo isn't there.
 * A champion GRID doesn't know (e.g. released after the GRID data) keeps the id "riot-{key}".
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "csv-parse/sync";
import type { ChampionInfo, StatsFile } from "@draft-vs/shared";

export const normalizeName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Data Dragon ids (match-v5 championName) whose normalised form differs from the display name. */
const DDRAGON_ID_ALIASES: Record<string, string> = {
  monkeyking: "wukong",
  nunu: "nunuwillump",
  renata: "renataglasc",
};

export interface DDragonChampions {
  version: string;
  /** Riot numeric key → display name */
  names: Record<string, string>;
  /** Riot numeric key → Data Dragon id, used in asset URLs (e.g. "62" → "MonkeyKing"). Missing in old caches. */
  ids?: Record<string, string>;
}

type FetchJson = (url: string) => Promise<unknown>;
const defaultFetchJson: FetchJson = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};

/** Latest Data Dragon champion list, cached in `cacheFile` so builds also work offline. */
export async function loadDDragon(cacheFile: string, fetchJson: FetchJson = defaultFetchJson): Promise<DDragonChampions | undefined> {
  try {
    const versions = (await fetchJson("https://ddragon.leagueoflegends.com/api/versions.json")) as string[];
    const version = versions[0]!;
    const data = (await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)) as {
      data: Record<string, { id: string; key: string; name: string }>;
    };
    const dd: DDragonChampions = { version, names: {}, ids: {} };
    for (const c of Object.values(data.data)) {
      dd.names[c.key] = c.name;
      dd.ids![c.key] = c.id;
    }
    writeFileSync(cacheFile, JSON.stringify(dd));
    return dd;
  } catch (e) {
    if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, "utf8")) as DDragonChampions;
    console.warn(`  Data Dragon unavailable (${(e as Error).message}); falling back to match championName`);
    return undefined;
  }
}

/** GRID champions keyed by normalised name. */
export function loadGridChampions(dataDir: string, statsFile: string): Map<string, ChampionInfo> {
  const out = new Map<string, ChampionInfo>();
  const csv = resolve(dataDir, "meta/characters.csv");
  if (existsSync(csv)) {
    const rows = parse(readFileSync(csv), { columns: true, skip_empty_lines: true }) as Record<string, string>[];
    for (const r of rows) if (r.title === "lol") out.set(normalizeName(r.name!), { id: r.character_id!, name: r.name! });
  }
  // characters.csv misses a few champions the event files have (Graves), so stats.json fills the gaps.
  if (existsSync(statsFile)) {
    for (const c of (JSON.parse(readFileSync(statsFile, "utf8")) as StatsFile).champions) {
      if (!out.has(normalizeName(c.name))) out.set(normalizeName(c.name), c);
    }
  }
  return out;
}

export class ChampionMapper {
  readonly unmapped = new Map<string, string>();
  private cache = new Map<string, ChampionInfo>();

  constructor(
    private grid: Map<string, ChampionInfo>,
    private ddragon?: DDragonChampions,
  ) {}

  /** riotKey = match-v5 championId; riotName = match-v5 championName (fallback only). */
  map(riotKey: string, riotName?: string): ChampionInfo {
    const hit = this.cache.get(riotKey);
    if (hit) return hit;
    const display = this.ddragon?.names[riotKey] ?? riotName ?? riotKey;
    const norm = normalizeName(display);
    const g = this.grid.get(norm) ?? this.grid.get(DDRAGON_ID_ALIASES[norm] ?? "");
    const info = g ?? { id: `riot-${riotKey}`, name: display };
    if (!g) this.unmapped.set(riotKey, display);
    this.cache.set(riotKey, info);
    return info;
  }
}
