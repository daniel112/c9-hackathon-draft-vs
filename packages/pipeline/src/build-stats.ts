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
import { LANES, type DraftRow, type Side, type StatsFile, type TeamChampRow, type TeamInfo } from "@draft-vs/shared";
import { zstdLines } from "./zstd-lines";
import { assignLanes, type TeamSlot } from "./lanes";
import { comparePatch, Counter, countGames, type CountGame } from "./counts";
import { updateIcons } from "./icons";
import { buildPositions } from "./positions";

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

interface ValidGame extends CountGame {
  /** player ids per team, in the same lane order as `teams[].champs` */
  players: string[][];
  gameId: string;
  seriesId: string;
  /** ISO start time from meta/games.csv */
  startedAt: string;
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
  return kept.map(({ g, teams }) => {
    const laneOrders = teams.map(() => lanes[ti++]!);
    return {
    gameId: g.game_id!,
    seriesId: g.series_id!,
    startedAt: g.started_at!,
    patch: g.patch!,
    winner: g.winner_team_id!,
    teams: teams.map((t, i) => {
      const laneOf = laneOrders[i]!;
      const champs = LANES.map((l) => t.slots[laneOf.indexOf(l)]!.champ);
      return { teamId: t.teamId, side: t.side, champs };
    }),
    players: teams.map((t, i) => LANES.map((l) => t.slots[laneOrders[i]!.indexOf(l)]!.player)),
    };
  });
}

/** Each team's record with and against every champion, all patches. */
function buildTeamStats(games: ValidGame[]): { teams: TeamInfo[]; teamChamps: TeamChampRow[] } {
  const names = new Map(readCsv("meta/teams.csv").map((t) => [t.team_id!, t.name!]));
  const teams = new Map<string, TeamInfo>();
  const rows = new Counter<TeamChampRow>();
  const row = (team: string, champ: string) =>
    rows.bump(`${team}|${champ}`, () => ({ team, champ, games: 0, wins: 0, vsGames: 0, vsWins: 0 }), () => {});
  for (const g of games) {
    for (const t of g.teams) {
      const won = t.teamId === g.winner ? 1 : 0;
      const info = teams.get(t.teamId) ?? {
        id: t.teamId,
        name: names.get(t.teamId) ?? t.teamId,
        games: 0,
        wins: 0,
        sides: { blue: { games: 0, wins: 0 }, red: { games: 0, wins: 0 } },
      };
      info.games++;
      info.wins += won;
      info.sides![t.side].games++;
      info.sides![t.side].wins += won;
      teams.set(t.teamId, info);
      const enemy = g.teams.find((o) => o.teamId !== t.teamId)!;
      for (const c of t.champs) {
        row(t.teamId, c);
        const r = rows.rows.get(`${t.teamId}|${c}`)!;
        r.games++;
        r.wins += won;
      }
      for (const c of enemy.champs) {
        row(t.teamId, c);
        const r = rows.rows.get(`${t.teamId}|${c}`)!;
        r.vsGames++;
        r.vsWins += won;
      }
    }
  }
  return {
    teams: [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)),
    teamChamps: [...rows.rows.values()],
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
  const meta = countGames(games);

  const names = new Map(readCsv("meta/characters.csv").map((c) => [c.character_id!, c.name!]));
  const draft = META_ONLY ? [] : await buildDraftStats(games, names);

  const used = new Set([...meta.champLane.map((r) => r.champ), ...draft.map((r) => r.champ)]);
  const starts = games.map((g) => g.startedAt).filter(Boolean).sort();
  const from = starts[0]?.slice(0, 10) ?? "";
  const to = starts[starts.length - 1]?.slice(0, 10) ?? "";
  const stats: StatsFile = {
    version: 1,
    source: "grid",
    sourceInfo: {
      from,
      to,
      seasons: from && to ? (from.slice(0, 4) === to.slice(0, 4) ? from.slice(0, 4) : `${from.slice(0, 4)}–${to.slice(0, 4)}`) : "",
      leagues: "LCK, LEC, LTA, LCS",
    },
    generatedAt: new Date().toISOString(),
    patches: Object.keys(meta.gamesByPatch).sort(comparePatch),
    totalGames: games.length,
    ...meta,
    champions: [...used].map((id) => ({ id, name: names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name)),
    draft,
    ...buildTeamStats(games),
  };
  const out = resolve(OUT_DIR, "stats.json");
  writeFileSync(out, JSON.stringify(stats));
  console.log(
    `wrote ${out} — ${stats.champions.length} champions, ${stats.patches.length} patches, ` +
      `${stats.champLane.length} champ-lane, ${stats.laneMatchups.length} matchup, ${stats.synergy.length} synergy, ` +
      `${stats.draft.length} draft rows, ${stats.teams?.length} teams, ${stats.teamChamps?.length} team-champion rows`,
  );
  if (!META_ONLY) {
    // Minimap simulation data: role positions by minute, death spots, structures (cached per series).
    const built = await buildPositions({
      games: games.map((g) => ({
        gameId: g.gameId,
        seriesId: g.seriesId,
        lanes: Object.fromEntries(
          g.teams.map((t) => [t.side, new Map(t.champs.map((c, i) => [c, LANES[i]!]))]),
        ) as Record<Side, Map<string, (typeof LANES)[number]>>,
        players: new Map(
          g.teams.flatMap((t, ti) => g.players[ti]!.map((p, i) => [p, { side: t.side, lane: LANES[i]! }] as const)),
        ),
      })),
      dataDir: DATA,
      cacheDir: CACHE_DIR,
      outFile: resolve(OUT_DIR, "positions.json"),
    });
    // The kill timing comes from the same feed pass, so stats.json is written again with it.
    if (built) {
      stats.tempo = built.tempo;
      writeFileSync(out, JSON.stringify(stats));
      console.log(`added kill tempo to ${out}`);
    }
  }
  await updateIcons();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
