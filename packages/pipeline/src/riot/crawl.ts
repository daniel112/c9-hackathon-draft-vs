/**
 * Ranked solo queue crawler, Diamond+ only.
 *
 *   1. league-v4: list Diamond+ players on one platform (Challenger, Grandmaster, Master, Diamond I–IV).
 *   2. match-v5:  each player's recent ranked solo match ids (queue 420).
 *   3. match-v5:  download each new match, keep a slim record (see match.ts).
 *
 * Everything is appended to generated/soloq/{platform}/ as it goes, so a run can be stopped
 * (Ctrl+C) and resumed at any time without losing or re-downloading matches.
 * "Diamond+" means games played by Diamond+ players; a few opponents may be lower ranked.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRng } from "@draft-vs/shared";
import type { RiotClient } from "./client";
import { RANKED_SOLO_QUEUE_ID, slimMatch, type RiotMatch, type SoloqMatch } from "./match";
import { regionalRoute, type Platform } from "./regions";

/** Highest first. Nothing below Diamond is ever requested. */
export const TIERS = ["CHALLENGER", "GRANDMASTER", "MASTER", "DIAMOND"] as const;
export type Tier = (typeof TIERS)[number];
const DIVISIONS = ["I", "II", "III", "IV"] as const;
const QUEUE = "RANKED_SOLO_5x5";

export function resolveTier(input: string): Tier {
  const t = input.trim().toUpperCase().replace(/[^A-Z]/g, "");
  const alias: Record<string, Tier> = { D: "DIAMOND", M: "MASTER", GM: "GRANDMASTER", C: "CHALLENGER", CHALL: "CHALLENGER" };
  const tier = (TIERS as readonly string[]).includes(t) ? (t as Tier) : alias[t];
  if (!tier) throw new Error(`--min-tier must be diamond, master, grandmaster or challenger (got "${input}")`);
  return tier;
}

export interface CrawlOptions {
  platform: Platform;
  /** lowest tier to include; never below DIAMOND */
  minTier: Tier;
  /** stop after this many new matches saved in this run */
  maxMatches: number;
  /** match ids requested per player (1–100) */
  perPlayer: number;
  /** only games from the last N days */
  days: number;
  /** pages (~205 players each) to read per Diamond division */
  diamondPages: number;
  /** shuffles the player order; any number */
  seed: number;
}

export const DEFAULT_CRAWL: Omit<CrawlOptions, "platform" | "seed"> = {
  minTier: "DIAMOND",
  maxMatches: 1000,
  perPlayer: 20,
  days: 14,
  diamondPages: 1,
};

interface PlayerState {
  tier: Tier;
  /** epoch ms of the last time we listed this player's matches */
  lastCrawled?: number;
}

/** Files for one platform: matches.jsonl, skipped.txt, players.json. */
export class CrawlStore {
  readonly matchesFile: string;
  private skippedFile: string;
  private playersFile: string;
  readonly seen = new Set<string>();
  /** matches saved across all runs */
  matchCount = 0;
  players: Record<string, PlayerState> = {};

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    this.matchesFile = resolve(dir, "matches.jsonl");
    this.skippedFile = resolve(dir, "skipped.txt");
    this.playersFile = resolve(dir, "players.json");
    if (existsSync(this.matchesFile))
      for (const line of readFileSync(this.matchesFile, "utf8").split("\n"))
        if (line) {
          this.seen.add((JSON.parse(line) as SoloqMatch).id);
          this.matchCount++;
        }
    if (existsSync(this.skippedFile))
      for (const id of readFileSync(this.skippedFile, "utf8").split("\n")) if (id) this.seen.add(id.split("\t")[0]!);
    if (existsSync(this.playersFile)) this.players = JSON.parse(readFileSync(this.playersFile, "utf8"));
  }

  saveMatch(m: SoloqMatch) {
    appendFileSync(this.matchesFile, JSON.stringify(m) + "\n");
    this.seen.add(m.id);
    this.matchCount++;
  }
  skip(id: string, reason: string) {
    appendFileSync(this.skippedFile, `${id}\t${reason}\n`);
    this.seen.add(id);
  }
  savePlayers() {
    writeFileSync(this.playersFile, JSON.stringify(this.players));
  }
}

interface LeagueEntry {
  puuid?: string;
  leaguePoints?: number;
}

/** All Diamond+ players at or above minTier, as puuid → tier. */
async function listPlayers(client: RiotClient, opts: CrawlOptions, log: (s: string) => void) {
  const host = opts.platform;
  const tiers = TIERS.slice(0, TIERS.indexOf(opts.minTier) + 1);
  const players = new Map<string, Tier>();
  let noPuuid = 0;
  const add = (entries: LeagueEntry[], tier: Tier) => {
    for (const e of entries) {
      if (!e.puuid) noPuuid++;
      else if (!players.has(e.puuid)) players.set(e.puuid, tier);
    }
  };

  for (const tier of tiers) {
    if (tier === "DIAMOND") {
      for (const div of DIVISIONS)
        for (let page = 1; page <= opts.diamondPages; page++) {
          const entries = await client.get<LeagueEntry[]>(host, `/lol/league/v4/entries/${QUEUE}/DIAMOND/${div}?page=${page}`);
          if (!entries?.length) break;
          add(entries, tier);
        }
    } else {
      const list = await client.get<{ entries: LeagueEntry[] }>(host, `/lol/league/v4/${tier.toLowerCase()}leagues/by-queue/${QUEUE}`);
      add(list?.entries ?? [], tier);
    }
    log(`  ${tier.toLowerCase()}: ${[...players.values()].filter((t) => t === tier).length} players`);
  }
  if (noPuuid) log(`  (${noPuuid} league entries had no puuid and were skipped)`);
  return players;
}

export interface CrawlSummary {
  saved: number;
  skipped: number;
  playersVisited: number;
  requests: number;
  totalMatches: number;
}

export async function crawl(
  client: RiotClient,
  store: CrawlStore,
  opts: CrawlOptions,
  log: (s: string) => void = console.log,
  now: () => number = Date.now,
): Promise<CrawlSummary> {
  if (!TIERS.includes(opts.minTier)) throw new Error("min tier must be Diamond or higher");
  const regional = regionalRoute(opts.platform);
  const started = now();
  const windowStart = started - opts.days * 86_400_000;

  log(`players (${opts.platform}, ${opts.minTier.toLowerCase()}+):`);
  const found = await listPlayers(client, opts, log);
  for (const [puuid, tier] of found) store.players[puuid] = { ...store.players[puuid], tier };
  store.savePlayers();

  // Never-crawled players first (shuffled, so tiers mix), then the least recently crawled.
  const rng = createRng(opts.seed);
  const fresh = [...found.keys()].filter((p) => !store.players[p]?.lastCrawled);
  for (let i = fresh.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [fresh[i], fresh[j]] = [fresh[j]!, fresh[i]!];
  }
  const revisit = [...found.keys()]
    .filter((p) => store.players[p]?.lastCrawled)
    .sort((a, b) => store.players[a]!.lastCrawled! - store.players[b]!.lastCrawled!);
  const order = [...fresh, ...revisit];
  log(`crawling up to ${opts.maxMatches} new matches from ${order.length} players (${fresh.length} new)`);

  let saved = 0;
  let skipped = 0;
  let visited = 0;
  const progress = () => {
    const mins = (now() - started) / 60_000;
    const rate = mins > 0 ? saved / mins : 0;
    const eta = rate > 0 ? ((opts.maxMatches - saved) / rate).toFixed(0) : "?";
    log(`  ${saved}/${opts.maxMatches} saved, ${skipped} skipped, ${visited} players, ${client.requests} requests, ` +
      `${rate.toFixed(0)}/min, ~${eta} min left`);
  };

  for (const puuid of order) {
    if (saved >= opts.maxMatches) break;
    const p = store.players[puuid]!;
    const since = Math.max(windowStart, (p.lastCrawled ?? 0) - 3_600_000);
    const crawledAt = now();
    const ids =
      (await client.get<string[]>(
        regional,
        `/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=${RANKED_SOLO_QUEUE_ID}&type=ranked` +
          `&start=0&count=${opts.perPlayer}&startTime=${Math.floor(since / 1000)}`,
      )) ?? [];
    visited++;

    for (const id of ids) {
      if (saved >= opts.maxMatches) break;
      if (store.seen.has(id)) continue;
      const raw = await client.get<RiotMatch>(regional, `/lol/match/v5/matches/${id}`);
      const r = raw ? slimMatch(raw, p.tier) : { skip: "not found" };
      if ("match" in r) {
        store.saveMatch(r.match);
        if (++saved % 25 === 0) progress();
      } else {
        store.skip(id, r.skip);
        skipped++;
      }
    }
    p.lastCrawled = crawledAt;
    store.savePlayers();
  }
  progress();
  return { saved, skipped, playersVisited: visited, requests: client.requests, totalMatches: store.matchCount };
}
