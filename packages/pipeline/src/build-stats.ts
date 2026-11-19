/**
 * Builds generated/stats.json from the GRID data repo (never copies raw data into this repo).
 *
 *   npm run stats                 # meta CSVs + one pass over event files (bans, first picks)
 *   npm run stats -- --meta-only  # meta CSVs only (seconds)
 *
 * Data dir: STL_DATA_DIR, default ../stl-hackathon-2026-grid-starter (relative to the repo root).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import {
  LANES,
  type ChampLaneRow,
  type DraftRow,
  type Lane,
  type LaneMatchupRow,
  type Side,
  type StatsFile,
  type SynergyRow,
} from "@draft-vs/shared";
import { zstdLines } from "./zstd-lines";
import { assignLanes, type TeamSlot } from "./lanes";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DATA = resolve(ROOT, process.env.STL_DATA_DIR ?? "../stl-hackathon-2026-grid-starter");
const OUT_DIR = resolve(ROOT, "generated");
const CACHE_DIR = resolve(OUT_DIR, "cache");
const META_ONLY = process.argv.includes("--meta-only");

type Row = Record<string, string>;
const readCsv = (rel: string): Row[] =>
  (parse(readFileSync(resolve(DATA, rel)), { columns: true, skip_empty_lines: true }) as Row[]).filter(
    (r) => r.title === "lol",
  );

const comparePatch = (a: string, b: string) => {
  const [a1 = 0, a2 = 0] = a.split(".").map(Number);
  const [b1 = 0, b2 = 0] = b.split(".").map(Number);
  return a1 - b1 || a2 - b2;
};

/** Accumulate counts keyed by a string, keeping the row shape. */
class Counter<T extends object> {
  readonly rows = new Map<string, T>();
  bump(key: string, init: () => T, update: (row: T) => void) {
    let r = this.rows.get(key);
    if (!r) this.rows.set(key, (r = init()));
    update(r);
  }
}

interface ValidGame {
  gameId: string;
  seriesId: string;
  patch: string;
  winner: string;
  /** team_id → side and 5 champion ids in lane order */
  teams: { teamId: string; side: Side; champs: string[] }[];
}

function loadGames(): ValidGame[] {
  if (!existsSync(resolve(DATA, "meta/games.csv"))) {
    throw new Error(`GRID data not found at ${DATA}. Set STL_DATA_DIR.`);
  }
  const games = readCsv("meta/games.csv").filter((g) => g.finished === "True" && g.patch && g.winner_team_id);
  const rosters = readCsv("meta/rosters.csv");

  // Roster row order is NOT reliable lane order after early 2025; lanes are inferred in lanes.ts.
  const byTeam = new Map<string, { side: Side; slots: TeamSlot[] }>();
  for (const r of rosters) {
    const key = `${r.game_id}|${r.team_id}`;
    const t = byTeam.get(key) ?? { side: r.side as Side, slots: [] };
    t.slots.push({ champ: r.character_id!, player: r.player_id! });
    byTeam.set(key, t);
  }

  const kept: { g: Row; teams: { teamId: string; side: Side; slots: TeamSlot[] }[] }[] = [];
  let skipped = 0;
  for (const g of games) {
    const teams = [g.team1_id!, g.team2_id!].map((teamId) => ({ teamId, ...byTeam.get(`${g.game_id}|${teamId}`)! }));
    if (teams.some((t) => !t.slots || t.slots.length !== 5) || teams[0]!.side === teams[1]!.side) {
      skipped++;
      continue;
    }
    kept.push({ g, teams });
  }
  console.log(`games: ${kept.length} usable, ${skipped} skipped (incomplete rosters)`);

  const allTeams = kept.flatMap((k) => k.teams.map((t) => t.slots));
  const lanes = assignLanes(allTeams);
  let ti = 0;
  return kept.map(({ g, teams }) => ({
    gameId: g.game_id!,
    seriesId: g.series_id!,
    patch: g.patch!,
    winner: g.winner_team_id!,
    teams: teams.map((t) => {
      const laneOf = lanes[ti++]!;
      const champs = LANES.map((l) => t.slots[laneOf.indexOf(l)]!.champ);
      return { teamId: t.teamId, side: t.side, champs };
    }),
  }));
}

function buildMetaStats(games: ValidGame[]) {
  const champLane = new Counter<ChampLaneRow>();
  const matchups = new Counter<LaneMatchupRow>();
  const synergy = new Counter<SynergyRow>();
  const gamesByPatch: Record<string, number> = {};
  const sides: StatsFile["sides"] = { blue: { games: 0, wins: 0 }, red: { games: 0, wins: 0 } };

  for (const g of games) {
    gamesByPatch[g.patch] = (gamesByPatch[g.patch] ?? 0) + 1;
    for (const t of g.teams) {
      const won = t.teamId === g.winner ? 1 : 0;
      sides[t.side].games++;
      sides[t.side].wins += won;
      t.champs.forEach((champ, i) => {
        const lane = LANES[i]!;
        champLane.bump(`${champ}|${g.patch}|${lane}`, () => ({ champ, patch: g.patch, lane, games: 0, wins: 0 }), (r) => {
          r.games++;
          r.wins += won;
        });
      });
      for (let i = 0; i < 5; i++)
        for (let j = i + 1; j < 5; j++) {
          const [a, b] = [t.champs[i]!, t.champs[j]!].sort();
          synergy.bump(`${a}|${b}|${g.patch}`, () => ({ a: a!, b: b!, patch: g.patch, games: 0, wins: 0 }), (r) => {
            r.games++;
            r.wins += won;
          });
        }
    }
    const [t1, t2] = g.teams as [ValidGame["teams"][0], ValidGame["teams"][0]];
    for (let i = 0; i < 5; i++) {
      const lane: Lane = LANES[i]!;
      const c1 = t1.champs[i]!;
      const c2 = t2.champs[i]!;
      const [a, b] = c1 < c2 ? [c1, c2] : [c2, c1];
      const aTeam = a === c1 ? t1.teamId : t2.teamId;
      matchups.bump(`${lane}|${a}|${b}|${g.patch}`, () => ({ lane, a, b, patch: g.patch, games: 0, aWins: 0 }), (r) => {
        r.games++;
        r.aWins += g.winner === aTeam ? 1 : 0;
      });
    }
  }
  return {
    gamesByPatch,
    sides,
    champLane: [...champLane.rows.values()],
    laneMatchups: [...matchups.rows.values()],
    synergy: [...synergy.rows.values()],
  };
}

interface CachedDraft {
  /** gameId → ordered actions */
  games: Record<string, { type: "ban" | "pick"; champ: string; name: string }[]>;
}

/** Final seriesState holds every played game's draftActions. Only the last snapshot line is parsed. */
async function readSeriesDraft(seriesId: string): Promise<CachedDraft> {
  const cacheFile = resolve(CACHE_DIR, `draft-${seriesId}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, "utf8")) as CachedDraft;

  let lastWithState: string | undefined;
  for await (const line of zstdLines(resolve(DATA, `lol/events_${seriesId}_grid.jsonl.zst`))) {
    if (line.includes('"seriesState"')) lastWithState = line;
  }
  const result: CachedDraft = { games: {} };
  if (lastWithState) {
    const env = JSON.parse(lastWithState) as { events: { seriesState?: { games?: unknown[] } }[] };
    const state = [...env.events].reverse().find((e) => e.seriesState)?.seriesState;
    for (const game of (state?.games ?? []) as {
      id: string;
      draftActions?: { type: string; draftable: { id: string; name: string } }[];
    }[]) {
      result.games[game.id] = (game.draftActions ?? []).map((a) => ({
        type: a.type === "pick" ? "pick" : "ban",
        champ: a.draftable.id,
        name: a.draftable.name,
      }));
    }
  }
  writeFileSync(cacheFile, JSON.stringify(result));
  return result;
}

async function buildDraftStats(games: ValidGame[], names: Map<string, string>): Promise<DraftRow[]> {
  const rows = new Counter<DraftRow>();
  const bySeries = new Map<string, ValidGame[]>();
  for (const g of games) bySeries.set(g.seriesId, [...(bySeries.get(g.seriesId) ?? []), g]);

  let done = 0;
  const started = Date.now();
  for (const [seriesId, seriesGames] of bySeries) {
    const draft = await readSeriesDraft(seriesId);
    for (const g of seriesGames) {
      const actions = draft.games[g.gameId] ?? [];
      const firstPick = actions.find((a) => a.type === "pick")?.champ;
      for (const a of actions) {
        if (!names.has(a.champ)) names.set(a.champ, a.name);
        rows.bump(`${a.champ}|${g.patch}`, () => ({ champ: a.champ, patch: g.patch, bans: 0, firstPicks: 0 }), (r) => {
          if (a.type === "ban") r.bans++;
          if (a.champ === firstPick && a.type === "pick") r.firstPicks++;
        });
      }
    }
    if (++done % 50 === 0 || done === bySeries.size) {
      console.log(`  event files: ${done}/${bySeries.size} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
    }
  }
  return [...rows.rows.values()];
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`data: ${DATA}`);
  const games = loadGames();
  const meta = buildMetaStats(games);

  const names = new Map(readCsv("meta/characters.csv").map((c) => [c.character_id!, c.name!]));
  const draft = META_ONLY ? [] : await buildDraftStats(games, names);

  const used = new Set([...meta.champLane.map((r) => r.champ), ...draft.map((r) => r.champ)]);
  const stats: StatsFile = {
    version: 1,
    generatedAt: new Date().toISOString(),
    patches: Object.keys(meta.gamesByPatch).sort(comparePatch),
    totalGames: games.length,
    ...meta,
    champions: [...used].map((id) => ({ id, name: names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name)),
    draft,
  };
  const out = resolve(OUT_DIR, "stats.json");
  writeFileSync(out, JSON.stringify(stats));
  console.log(
    `wrote ${out} — ${stats.champions.length} champions, ${stats.patches.length} patches, ` +
      `${stats.champLane.length} champ-lane, ${stats.laneMatchups.length} matchup, ${stats.synergy.length} synergy, ` +
      `${stats.draft.length} draft rows`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
