/**
 * TEMPORARY (Clash mode, to be removed): a local API inside the Vite dev/preview server.
 *
 *   GET /api/clash?mine=<op.gg multisearch link>&enemy=<op.gg multisearch link>
 *
 * Looks each player up on the official Riot API (account-v1, champion-mastery-v4, match-v5) with
 * RIOT_API_KEY from .env (never sent to the browser), predicts roles, and recommends bans and
 * picks. OP.GG itself is never fetched: its link only names the players.
 * Riot responses are cached in memory and in generated/clash-cache/ (git-ignored).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
// Relative import (not "@draft-vs/shared"): Vite loads its config with Node, which can't import the
// package's TypeScript source by name, but bundles relative imports.
import { LANES, StatsIndex, type ChampId, type Lane, type StatsFile } from "../../packages/shared/src/index";
import { RiotClient, RiotKeyError } from "../../packages/pipeline/src/riot/client";
import { ChampionMapper, loadDDragon, loadGridChampions } from "../../packages/pipeline/src/riot/champions";
import { regionalRoute, resolvePlatform, type Platform } from "../../packages/pipeline/src/riot/regions";
import { parseOpggLink, riotIdText, type RiotId } from "./src/lib/opgg";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const GEN = ROOT + "generated/";
const CACHE = GEN + "clash-cache/";
/** Ranked matches read per player (each costs one request on a rate-limited key). */
const MATCHES_PER_PLAYER = 8;

const POSITION: Record<string, Lane> = { TOP: "top", JUNGLE: "jungle", MIDDLE: "mid", BOTTOM: "bot", UTILITY: "support" };

export interface ClashChamp {
  champ: ChampId;
  name: string;
  games: number;
  wins: number;
  mastery: number;
}
export interface ClashPlayer {
  riotId: string;
  found: boolean;
  error?: string;
  role?: Lane;
  /** share of their recent ranked games in that role (0–1), or undefined if guessed from mastery */
  roleShare?: number;
  champs: ClashChamp[];
}
export interface ClashSuggestion {
  champ: ChampId;
  name: string;
  /** the player it's about */
  player: string;
  reason: string;
}
export interface ClashReport {
  region: string;
  statsLabel: string;
  teams: { mine: ClashPlayer[]; enemy: ClashPlayer[] };
  bans: ClashSuggestion[];
  picks: { player: string; role?: Lane; options: ClashSuggestion[] }[];
  warnings: string[];
}

// ---------- Riot lookups ----------

interface MatchSlim {
  queueId: number;
  participants: { puuid: string; championId: number; championName: string; teamPosition: string; win: boolean }[];
}

const memo = new Map<string, unknown>();
async function cached<T>(key: string, load: () => Promise<T>, disk = false): Promise<T> {
  if (memo.has(key)) return memo.get(key) as T;
  const file = CACHE + key.replace(/[^a-zA-Z0-9_-]/g, "_") + ".json";
  if (disk && existsSync(file)) {
    const v = JSON.parse(readFileSync(file, "utf8")) as T;
    memo.set(key, v);
    return v;
  }
  const v = await load();
  memo.set(key, v);
  if (disk && v != null) {
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify(v));
  }
  return v;
}

interface RawPlayer {
  id: RiotId;
  found: boolean;
  error?: string;
  /** riot champion key → stats */
  pool: Map<string, { name: string; games: number; wins: number; mastery: number }>;
  roleGames: Partial<Record<Lane, number>>;
}

async function lookup(client: RiotClient, platform: Platform, id: RiotId): Promise<RawPlayer> {
  const route = regionalRoute(platform);
  const accountHost = route === "sea" ? "asia" : route;
  const out: RawPlayer = { id, found: false, pool: new Map(), roleGames: {} };
  const acct = await cached(`acct-${accountHost}-${riotIdText(id).toLowerCase()}`, () =>
    client.get<{ puuid: string }>(accountHost, `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(id.gameName)}/${encodeURIComponent(id.tagLine)}`),
  );
  if (!acct?.puuid) return { ...out, error: "Riot ID not found" };
  out.found = true;
  const puuid = acct.puuid;

  const mastery =
    (await cached(`mastery-${platform}-${puuid}`, () =>
      client.get<{ championId: number; championPoints: number }[]>(platform, `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}/top?count=10`),
    )) ?? [];
  for (const m of mastery) out.pool.set(String(m.championId), { name: "", games: 0, wins: 0, mastery: m.championPoints });

  const ids =
    (await cached(`ids-${route}-${puuid}`, () =>
      client.get<string[]>(route, `/lol/match/v5/matches/by-puuid/${puuid}/ids?type=ranked&start=0&count=${MATCHES_PER_PLAYER}`),
    )) ?? [];
  for (const mid of ids) {
    const m = await cached(
      `match-${mid}`,
      async () => {
        const raw = await client.get<{ info: MatchSlim }>(route, `/lol/match/v5/matches/${mid}`);
        if (!raw) return null;
        return {
          queueId: raw.info.queueId,
          participants: raw.info.participants.map((p) => ({
            puuid: p.puuid,
            championId: p.championId,
            championName: p.championName,
            teamPosition: p.teamPosition,
            win: p.win,
          })),
        } satisfies MatchSlim;
      },
      true,
    );
    const me = m?.participants.find((p) => p.puuid === puuid);
    if (!me) continue;
    const key = String(me.championId);
    const cur = out.pool.get(key) ?? { name: me.championName, games: 0, wins: 0, mastery: 0 };
    cur.games++;
    cur.wins += me.win ? 1 : 0;
    cur.name ||= me.championName;
    out.pool.set(key, cur);
    const lane = POSITION[me.teamPosition];
    if (lane) out.roleGames[lane] = (out.roleGames[lane] ?? 0) + 1;
  }
  return out;
}

// ---------- roles and recommendations ----------

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

/** Give every found player a different role, preferring what they've played (then their champions' usual roles). */
function assignRoles(idx: StatsIndex, players: ClashPlayer[], raw: RawPlayer[]) {
  const pref = raw.map((r, i) => {
    const w: Record<Lane, number> = { top: 0.1, jungle: 0.1, mid: 0.1, bot: 0.1, support: 0.1 };
    for (const l of LANES) w[l] += (r.roleGames[l] ?? 0) * 3;
    for (const c of players[i]!.champs) {
      const main = idx.mainRole(c.champ);
      if (main) w[main.lane] += Math.log10(1 + c.mastery) / 2 + c.games * 0.5;
    }
    const total = LANES.reduce((s, l) => s + w[l], 0);
    return Object.fromEntries(LANES.map((l) => [l, w[l] / total])) as Record<Lane, number>;
  });
  const found = players.map((p, i) => (p.found ? i : -1)).filter((i) => i >= 0);
  let best: Lane[] = [];
  let bestV = -Infinity;
  for (const perm of permutations([...LANES])) {
    const v = found.reduce((s, pi, k) => s + Math.log(pref[pi]![perm[k]!]), 0);
    if (v > bestV) {
      bestV = v;
      best = perm;
    }
  }
  found.forEach((pi, k) => {
    const lane = best[k]!;
    const games = LANES.reduce((s, l) => s + (raw[pi]!.roleGames[l] ?? 0), 0);
    players[pi]!.role = lane;
    players[pi]!.roleShare = games ? (raw[pi]!.roleGames[lane] ?? 0) / games : undefined;
  });
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const kPoints = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** How comfortable a player is on a champion: mastery plus recent ranked games and results. */
function comfort(c: ClashChamp, maxMastery: number) {
  const m = maxMastery ? Math.sqrt(c.mastery / maxMastery) : 0;
  const recent = Math.min(1, c.games / 5);
  const wr = (c.wins + 1) / (c.games + 2);
  return (0.45 * m + 0.55 * recent) * (0.6 + 0.8 * wr);
}

/** How good a champion is right now in a role, from our stats (1 = average). */
function meta(idx: StatsIndex, champ: ChampId, role?: Lane) {
  const rg = role ? idx.roleGames(champ, role) : 1;
  if (role && rg < 5) return 0.45; // off-role for this champion
  return 1 + (idx.winRate(champ, role) - 0.5) * 6;
}

function recommend(idx: StatsIndex, mine: ClashPlayer[], enemy: ClashPlayer[]) {
  const bans: (ClashSuggestion & { score: number })[] = [];
  for (const p of enemy.filter((e) => e.found)) {
    const maxM = Math.max(1, ...p.champs.map((c) => c.mastery));
    for (const c of p.champs) {
      const score = comfort(c, maxM) * meta(idx, c.champ, p.role);
      const bits = [c.games ? `${c.games} recent game${c.games === 1 ? "" : "s"}, ${pct(c.wins / c.games)} wins` : "", c.mastery ? `${kPoints(c.mastery)} mastery` : ""].filter(Boolean);
      bans.push({ champ: c.champ, name: c.name, player: p.riotId, score, reason: `${p.riotId}${p.role ? ` (${p.role})` : ""}: ${bits.join(", ")}` });
    }
  }
  bans.sort((a, b) => b.score - a.score);
  const banList: ClashSuggestion[] = [];
  for (const b of bans) if (!banList.some((x) => x.champ === b.champ) && banList.length < 5) banList.push(b);
  const banned = new Set(banList.map((b) => b.champ));

  const enemyByRole = new Map(enemy.filter((e) => e.role).map((e) => [e.role!, e]));
  const picks = mine
    .filter((p) => p.found)
    .map((p) => {
      const maxM = Math.max(1, ...p.champs.map((c) => c.mastery));
      const foe = p.role ? enemyByRole.get(p.role) : undefined;
      const foeMain = foe?.champs[0];
      const options = p.champs
        .filter((c) => !banned.has(c.champ))
        .map((c) => {
          let score = comfort(c, maxM) * meta(idx, c.champ, p.role);
          let vs = "";
          if (foeMain && p.role) {
            const m = idx.laneMatchup(p.role, c.champ, foeMain.champ);
            if (m.games >= 2) {
              score *= 0.7 + 0.6 * m.wr;
              vs = `, ${pct(m.wr)} vs ${foeMain.name}`;
            }
          }
          const bits = [c.games ? `${c.games} recent game${c.games === 1 ? "" : "s"}, ${pct(c.wins / c.games)} wins` : "", c.mastery ? `${kPoints(c.mastery)} mastery` : ""].filter(Boolean);
          return {
            champ: c.champ,
            name: c.name,
            player: p.riotId,
            score,
            reason: `${bits.join(", ")}; ${pct(idx.winRate(c.champ, p.role))} win rate in ${p.role ?? "their role"}${vs}`,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ score: _s, ...rest }) => rest);
      return { player: p.riotId, role: p.role, options };
    });
  return { bans: banList, picks };
}

// ---------- the endpoint ----------

let client: RiotClient | undefined;
let mapper: ChampionMapper | undefined;

async function report(mineLink: string, enemyLink: string): Promise<ClashReport> {
  const mineTeam = parseOpggLink(mineLink);
  const enemyTeam = parseOpggLink(enemyLink);
  const platform = resolvePlatform(mineTeam.region);
  const warnings: string[] = [];
  if (enemyTeam.region !== mineTeam.region) warnings.push(`The links use different regions; using ${mineTeam.region.toUpperCase()} for both.`);

  if (existsSync(ROOT + ".env")) process.loadEnvFile(ROOT + ".env");
  client ??= new RiotClient(process.env.RIOT_API_KEY ?? "", undefined, undefined, () => {});
  if (!mapper) {
    const dd = await loadDDragon(GEN + "soloq/ddragon-champions.json");
    mapper = new ChampionMapper(loadGridChampions(process.env.STL_DATA_DIR ?? ROOT + "../stl-hackathon-2026-grid-starter", GEN + "stats.json"), dd);
  }

  // Meta numbers: solo queue (Diamond+) when available, else pro play.
  const soloq = GEN + `stats-soloq-${platform}.json`;
  const statsFile = existsSync(soloq) ? soloq : GEN + "stats.json";
  const stats = JSON.parse(readFileSync(statsFile, "utf8")) as StatsFile;
  const idx = new StatsIndex(stats, stats.patches.at(-1)!);
  const statsLabel =
    stats.source === "soloq" ? `Solo queue, Diamond+ ${platform.toUpperCase()} (${stats.totalGames.toLocaleString()} games)` : `Pro play (${stats.totalGames.toLocaleString()} games)`;

  const raw = await Promise.all([...mineTeam.players, ...enemyTeam.players].map((id) => lookup(client!, platform, id)));
  const toPlayer = (r: RawPlayer): ClashPlayer => ({
    riotId: riotIdText(r.id),
    found: r.found,
    error: r.error,
    champs: [...r.pool]
      .map(([key, v]) => {
        const info = mapper!.map(key, v.name);
        return { champ: info.id, name: info.name, games: v.games, wins: v.wins, mastery: v.mastery };
      })
      .sort((a, b) => b.games * 40000 + b.mastery - (a.games * 40000 + a.mastery))
      .slice(0, 8),
  });
  const mineRaw = raw.slice(0, mineTeam.players.length);
  const enemyRaw = raw.slice(mineTeam.players.length);
  const mine = mineRaw.map(toPlayer);
  const enemy = enemyRaw.map(toPlayer);
  assignRoles(idx, mine, mineRaw);
  assignRoles(idx, enemy, enemyRaw);
  for (const p of [...mine, ...enemy]) if (!p.found) warnings.push(`${p.riotId}: ${p.error ?? "not found"}`);
  return { region: platform, statsLabel, teams: { mine, enemy }, ...recommend(idx, mine, enemy), warnings };
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "", "http://local");
  const send = (status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };
  try {
    send(200, await report(url.searchParams.get("mine") ?? "", url.searchParams.get("enemy") ?? ""));
  } catch (e) {
    const msg = (e as Error).message;
    send(e instanceof RiotKeyError ? 401 : 400, { error: msg });
  }
}

/** Vite plugin: serves /api/clash in `npm run dev` and `npm run preview` (local only). */
export function clashApi(): Plugin {
  return {
    name: "draft-vs-clash-api",
    configureServer(server) {
      server.middlewares.use("/api/clash", (req, res) => void handle(req, res));
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/clash", (req, res) => void handle(req, res));
    },
  };
}
