/**
 * Builds generated/positions.json for the minimap simulation: where each role stands by game
 * minute, where champions die, and where structures and objectives are. GRID only.
 *
 * Reads every game snapshot of every series feed (streamed, never loaded whole). Each series'
 * samples are cached in generated/cache/pos-{seriesId}.json, so reruns only aggregate.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  LANES,
  createRng,
  type GameTempo,
  type TempoObjective,
  type Lane,
  type MapPoint,
  type MapStructure,
  type PositionsFile,
  type Side,
} from "@draft-vs/shared";
import { zstdLines } from "./zstd-lines";

/** Seconds between position samples per game. */
const SAMPLE_EVERY_S = 20;
/** Whole-game tracks kept per role/side, and the minimum minutes a track must cover. */
const KEEP_TRACKS = 24;
const MIN_TRACK_MINUTES = 22;
/** Sample points kept per role/side/minute and per death minute. */
const KEEP_ROLE = 24;
const KEEP_DEATHS = 60;
/** Last minute bucket; later samples go into it. */
export const MAX_MINUTE = 45;
/** Riot's map 11 frame (Data Dragon map.json), which the minimap image covers. */
const MAP_FRAME = { min: { x: -120, y: -120 }, max: { x: 14870, y: 14980 } };

/** What the pipeline knows about a game: lanes come from the stats build (lanes.ts). */
export interface PositionGame {
  gameId: string;
  seriesId: string;
  /** per side, champion id → lane */
  lanes: Record<Side, Map<string, Lane>>;
  /**
   * player id → side and lane. The main lookup: feed snapshots name a player's champion and
   * team side only now and then.
   */
  players?: Map<string, { side: Side; lane: Lane }>;
}

/** One series' raw samples (cached). */
interface SeriesSamples {
  /** [side, lane, minute, x, y, track] (track = `${gameId}|${playerId}`) */
  roles: [Side, Lane, number, number, number, string?][];
  /** [minute, x, y] */
  deaths: [number, number, number][];
  structures?: MapStructure[];
  objectives?: Record<string, MapPoint>;
  /** Kill timing: [gameId, seconds, side of the champion who died] (missing in caches from before it was added). */
  kills?: [string, number, Side][];
  /** gameId → last clock second seen (the game's length) */
  ends?: Record<string, number>;
  /** Objective and tower timing: [gameId, seconds, kind, tower id] (missing in caches from before it was added). */
  plays2?: [string, number, TempoObjective, string?][];
}

/** Feed event type → objective kind (towers come from `team-destroyed-tower`). */
function playKind(type: string): TempoObjective | undefined {
  if (type === "team-destroyed-tower" || type === "player-destroyed-tower") return "tower";
  const m = /^player-completed-slay(\w+)$/.exec(type);
  if (!m) return undefined;
  const t = m[1]!;
  if (t === "VoidGrub") return "grubs";
  if (t === "RiftHerald") return "herald";
  if (t === "Baron") return "baron";
  if (t.endsWith("Atakhan")) return "atakhan";
  if (/^Elder/.test(t)) return "elder";
  if (t.endsWith("Drake") || t.endsWith("Dragon")) return "dragon";
  return undefined;
}
/** Void Grubs killed this close together (seconds) are one take. */
const GRUB_GAP_S = 60;
/** The feed can report one objective more than once; repeats this close together (seconds) are one. */
const REPEAT_GAP_S = 30;

/** Deaths this close together (seconds) count as one fight. */
const FIGHT_GAP_S = 20;

/** Pool kill timing from every series into fights per minute and fight results (see `GameTempo`). */
function buildTempo(samples: Pick<SeriesSamples, "kills" | "ends">[]): GameTempo {
  const gamesAt: number[] = Array(MAX_MINUTE + 1).fill(0);
  const fightsAt: number[] = Array(MAX_MINUTE + 1).fill(0);
  const sizes = new Map<string, number>();
  for (const s of samples) {
    const byGame = new Map<string, [number, Side][]>();
    for (const [g, sec, side] of s.kills ?? []) (byGame.get(g) ?? byGame.set(g, []).get(g)!).push([sec, side]);
    for (const [g, end] of Object.entries(s.ends ?? {})) {
      for (let m = 0; m <= minuteOf(end); m++) gamesAt[m]!++;
      const deaths = (byGame.get(g) ?? []).sort((x, y) => x[0] - y[0]);
      let i = 0;
      while (i < deaths.length) {
        const start = deaths[i]![0];
        const died = { blue: 0, red: 0 };
        let last = start;
        while (i < deaths.length && deaths[i]![0] - last <= FIGHT_GAP_S) {
          last = deaths[i]![0];
          died[deaths[i]![1]]++;
          i++;
        }
        fightsAt[minuteOf(start)]!++;
        // Kills by each side are the other side's deaths.
        const a = Math.max(died.blue, died.red);
        const b = Math.min(died.blue, died.red);
        sizes.set(`${a}-${b}`, (sizes.get(`${a}-${b}`) ?? 0) + 1);
      }
    }
  }
  return {
    gamesAt,
    fightsAt,
    fightSizes: [...sizes]
      .map(([k, count]) => {
        const [a, b] = k.split("-").map(Number) as [number, number];
        return { a, b, count };
      })
      .sort((x, y) => y.count - x.count),
  };
}

interface SnapPlayer {
  id: string;
  character?: { id: string };
  position?: MapPoint;
  alive?: boolean;
}
interface SnapGame {
  id: string;
  clock?: { currentSeconds?: number };
  teams?: { side?: string; players?: SnapPlayer[] }[];
  structures?: { id: string; type: string; side: string; position?: MapPoint }[];
  nonPlayerCharacters?: { id: string; position?: MapPoint | null }[];
}

const minuteOf = (s: number) => Math.min(MAX_MINUTE, Math.floor(s / 60));

/** "blue-turret-top-1" → structure info (positions from the feed). */
export function toStructure(s: { id: string; type: string; side: string; position?: MapPoint }): MapStructure | undefined {
  if (!s.position || (s.side !== "blue" && s.side !== "red")) return undefined;
  const m = /^(blue|red)-(turret|inhibitor|nexus)(?:-(top|mid|bot|base))?(?:-(\d))?$/.exec(s.id);
  if (!m) return undefined;
  const type = m[2] === "turret" ? "tower" : (m[2] as "inhibitor" | "nexus");
  const lane = (m[3] ?? "base") as MapStructure["lane"];
  return { id: s.id, type, side: s.side, lane, tier: type === "tower" && lane !== "base" ? Number(m[4] ?? 0) : 0, x: s.position.x, y: s.position.y };
}

/** Objective pits we draw (several GRID NPCs share one pit). */
export function toObjectives(npcs: SnapGame["nonPlayerCharacters"]): Record<string, MapPoint> {
  const out: Record<string, MapPoint> = {};
  const pit = (key: string, ids: RegExp) => {
    const pts = (npcs ?? []).filter((n) => ids.test(n.id) && n.position).map((n) => n.position!);
    if (pts.length) out[key] = { x: avg(pts.map((p) => p.x)), y: avg(pts.map((p) => p.y)) };
  };
  pit("dragon", /Drake$|^elderDragon$/);
  pit("baron", /^baron$/);
  pit("riftHerald", /^riftHerald$/);
  pit("voidGrubs", /^voidGrub/);
  pit("atakhan", /Atakhan$/);
  return out;
}
/** Per kind, per occurrence: games it happened in and its minute histogram (see `GameTempo.objectives`). */
function buildObjectives(samples: Pick<SeriesSamples, "plays2">[]): GameTempo["objectives"] {
  const out: NonNullable<GameTempo["objectives"]> = {};
  for (const s of samples) {
    const byGame = new Map<string, [number, TempoObjective, string?][]>();
    for (const [g, sec, kind, id] of s.plays2 ?? []) (byGame.get(g) ?? byGame.set(g, []).get(g)!).push([sec, kind, id]);
    for (const plays of byGame.values()) {
      plays.sort((a, b) => a[0] - b[0]);
      const seen = new Map<TempoObjective, number>();
      const last = new Map<TempoObjective, number>();
      const towers = new Set<string>();
      for (const [sec, kind, id] of plays) {
        // Towers: each tower once (two event types report it). Others: repeats close together are one take.
        if (kind === "tower") {
          if (!id || towers.has(id)) continue;
          towers.add(id);
        } else {
          const gap = kind === "grubs" ? GRUB_GAP_S : REPEAT_GAP_S;
          const repeat = sec - (last.get(kind) ?? -Infinity) <= gap;
          last.set(kind, sec);
          if (repeat) continue;
        }
        const n = seen.get(kind) ?? 0;
        seen.set(kind, n + 1);
        const list = (out[kind] ??= []);
        const entry = (list[n] ??= { games: 0, minutes: Array(MAX_MINUTE + 1).fill(0) });
        entry.games++;
        entry.minutes[minuteOf(sec)]!++;
      }
    }
  }
  return out;
}

const avg = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);

/** Sample positions and deaths from one series feed. */
export async function sampleSeries(file: string, games: Map<string, PositionGame>): Promise<SeriesSamples> {
  const out: SeriesSamples = { roles: [], deaths: [], kills: [], ends: {}, plays2: [] };
  const nextSample = new Map<string, number>();
  const wasAlive = new Map<string, boolean>(); // `${gameId}|${playerId}`
  // Snapshots only include a player's champion now and then, so remember it.
  const champOf = new Map<string, string>(); // `${gameId}|${playerId}` → champion id
  for await (const line of zstdLines(file)) {
    if (!line.includes('"seriesState"')) continue;
    const env = JSON.parse(line) as { events: { type?: string; target?: { id?: string }; seriesState?: { games?: SnapGame[] } }[] };
    for (const e of env.events) {
      const g = e.seriesState?.games?.at(-1);
      if (!g) continue;
      const meta = games.get(g.id);
      if (!meta) continue;
      const kind = e.type ? playKind(e.type) : undefined;
      if (kind) out.plays2!.push([g.id, g.clock?.currentSeconds ?? 0, kind, kind === "tower" ? e.target?.id : undefined]);
      if (!out.structures && g.structures?.length) {
        const st = g.structures.map(toStructure).filter((s): s is MapStructure => !!s);
        if (st.length >= 30) out.structures = st;
      }
      if (Object.keys(out.objectives ?? {}).length < 5 && g.nonPlayerCharacters?.length) {
        out.objectives = { ...toObjectives(g.nonPlayerCharacters), ...out.objectives };
      }
      const sec = g.clock?.currentSeconds ?? 0;
      out.ends![g.id] = Math.max(out.ends![g.id] ?? 0, sec);
      const sample = sec >= (nextSample.get(g.id) ?? 0);
      if (sample) nextSample.set(g.id, sec + SAMPLE_EVERY_S);
      for (const t of g.teams ?? []) {
        for (const p of t.players ?? []) {
          const who = meta.players?.get(p.id);
          const side = (t.side === "blue" || t.side === "red" ? t.side : who?.side) as Side | undefined;
          if (!side) continue;
          const pos = p.position;
          const key = `${g.id}|${p.id}`;
          if (wasAlive.get(key) === true && p.alive === false) {
            if (pos) out.deaths.push([minuteOf(sec), pos.x, pos.y]);
            out.kills!.push([g.id, sec, side]);
          }
          if (p.alive !== undefined) wasAlive.set(key, p.alive);
          if (p.character?.id) champOf.set(key, p.character.id);
          const champ = champOf.get(key);
          const lane = who?.lane ?? (champ ? meta.lanes[side].get(champ) : undefined);
          if (sample && sec > 0 && pos && p.alive !== false && lane) out.roles.push([side, lane, minuteOf(sec), pos.x, pos.y, key]);
        }
      }
    }
  }
  return out;
}

export async function buildPositions(opts: {
  games: PositionGame[];
  dataDir: string;
  cacheDir: string;
  outFile: string;
  log?: (s: string) => void;
}): Promise<{ positions: PositionsFile; tempo: GameTempo } | undefined> {
  const log = opts.log ?? console.log;
  const bySeries = new Map<string, Map<string, PositionGame>>();
  for (const g of opts.games) {
    const m = bySeries.get(g.seriesId) ?? new Map();
    m.set(g.gameId, g);
    bySeries.set(g.seriesId, m);
  }

  const roles = new Map<string, number[][]>();
  const deaths = new Map<number, number[][]>();
  /** `${side}|${lane}` → track id → minute → point */
  const tracks = new Map<string, Map<string, Map<number, [number, number]>>>();
  let structures: MapStructure[] | undefined;
  let objectives: Record<string, MapPoint> | undefined;
  const tempoSamples: Pick<SeriesSamples, "kills" | "ends" | "plays2">[] = [];
  let done = 0;
  const started = Date.now();
  for (const [sid, games] of bySeries) {
    const cache = resolve(opts.cacheDir, `pos-${sid}.json`);
    let s: SeriesSamples;
    const cached = existsSync(cache) ? (JSON.parse(readFileSync(cache, "utf8")) as SeriesSamples) : undefined;
    // Caches written before kill and objective timing were recorded are sampled again.
    if (cached?.kills && cached.plays2) s = cached;
    else {
      const file = resolve(opts.dataDir, `lol/events_${sid}_grid.jsonl.zst`);
      s = existsSync(file) ? await sampleSeries(file, games) : { roles: [], deaths: [] };
      writeFileSync(cache, JSON.stringify(s));
    }
    for (const [side, lane, min, x, y, track] of s.roles) {
      const k = `${side}|${lane}|${min}`;
      (roles.get(k) ?? roles.set(k, []).get(k)!).push([x, y]);
      if (track) {
        const rk = `${side}|${lane}`;
        const byTrack = tracks.get(rk) ?? tracks.set(rk, new Map()).get(rk)!;
        const t = byTrack.get(track) ?? byTrack.set(track, new Map()).get(track)!;
        if (!t.has(min)) t.set(min, [x, y]);
      }
    }
    for (const [min, x, y] of s.deaths) (deaths.get(min) ?? deaths.set(min, []).get(min)!).push([x, y]);
    tempoSamples.push({ kills: s.kills, ends: s.ends, plays2: s.plays2 });
    structures ??= s.structures;
    // Some pits (e.g. Atakhan) only have a position in some games: fill gaps from any series.
    if (s.objectives) objectives = { ...s.objectives, ...objectives };
    if (++done % 100 === 0 || done === bySeries.size)
      log(`  positions: ${done}/${bySeries.size} series (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  }
  if (!structures || !objectives) {
    log("  positions: no map structures found, skipped");
    return undefined;
  }

  // Keep a fixed-size, reproducible sample per bucket.
  const rng = createRng(11);
  const keep = (pts: number[][], n: number) => {
    const a = [...pts];
    for (let i = a.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a.slice(0, n).flatMap(([x, y]) => [Math.round(x!), Math.round(y!)]);
  };
  const file: PositionsFile = {
    version: 1,
    generatedAt: new Date().toISOString(),
    games: opts.games.length,
    map: MAP_FRAME,
    structures,
    objectives,
    roles: Object.fromEntries([...roles].sort().map(([k, pts]) => [k, keep(pts, KEEP_ROLE)])),
    deaths: Object.fromEntries([...deaths].sort((a, b) => a[0] - b[0]).map(([m, pts]) => [String(m), keep(pts, KEEP_DEATHS)])),
    tracks: Object.fromEntries(
      [...tracks].sort().map(([rk, byTrack]) => {
        const full = [...byTrack.values()].filter((t) => t.size >= MIN_TRACK_MINUTES);
        const flat = full.map((t) => {
          const last = Math.max(...t.keys());
          const out: number[] = [];
          for (let m = 0; m <= last; m++) {
            const p = t.get(m);
            out.push(p ? Math.round(p[0]) : -1, p ? Math.round(p[1]) : -1);
          }
          return out;
        });
        // Reproducible pick of KEEP_TRACKS tracks.
        for (let i = flat.length - 1; i > 0; i--) {
          const j = rng.int(i + 1);
          [flat[i], flat[j]] = [flat[j]!, flat[i]!];
        }
        return [rk, flat.slice(0, KEEP_TRACKS)];
      }),
    ),
  };
  writeFileSync(opts.outFile, JSON.stringify(file));
  const tempo: GameTempo = { ...buildTempo(tempoSamples), objectives: buildObjectives(tempoSamples) };
  const games = tempo.gamesAt[0] ?? 0;
  log(`  tempo: ${games} games, ${(tempo.fightsAt.reduce((a, b) => a + b, 0) / Math.max(1, games)).toFixed(1)} fights per game`);
  const nRole = [...roles.values()].reduce((a, p) => a + p.length, 0);
  log(
    `wrote ${opts.outFile} — ${nRole} role samples in ${roles.size} buckets, ` +
      `${[...deaths.values()].reduce((a, p) => a + p.length, 0)} deaths, ${structures.length} structures`,
  );
  return { positions: file, tempo };
}

export const laneIndex = (l: Lane) => LANES.indexOf(l);
