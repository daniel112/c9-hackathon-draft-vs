/**
 * Minimap state for the simulation: where each champion stands, which structures are down and
 * where the current play happens. Pure and deterministic (same draft + seed → same picture).
 *
 * Champions move between real positions pros stood at for their role and minute (GRID
 * positions.json); the current event pulls the involved champions to where that kind of play
 * happens (death spots, objective pits, the tower being taken).
 */
import type { ChampId, DraftState, Lane, MapPoint, PositionsFile, Side, SimEvent } from "./types";
import { LANES } from "./types";

export interface MapChampion {
  champ: ChampId;
  side: Side;
  lane: Lane;
  /** map units */
  x: number;
  y: number;
  alive: boolean;
  /** part of the play being shown */
  active: boolean;
}

export interface MapPlay {
  kind: NonNullable<SimEvent["kind"]>;
  side: Side;
  x: number;
  y: number;
}

export interface MinimapFrame {
  minute: number;
  champions: MapChampion[];
  /** GRID structure ids destroyed so far */
  destroyed: Set<string>;
  play?: MapPlay;
}

/** Small stable hash for picking samples deterministically. */
function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const OBJECTIVE_PIT: Partial<Record<NonNullable<SimEvent["kind"]>, string>> = {
  dragon: "dragon",
  baron: "baron",
  herald: "riftHerald",
  grubs: "voidGrubs",
};

/**
 * Where a role stands at a minute. With tracks, each champion (salt) follows one real player's
 * game, so movement is coherent (including lane swaps); otherwise a sample from that minute.
 */
/**
 * Whether a path has a real sample at least every `MAX_PATH_GAP` minutes up to `until`. Paths are -1 where the
 * feed had no sample: after their game ended, and in a few games for 10–20 minutes mid-game. Holding the last
 * point over a gap like that froze champions on the map (often in base).
 */
const MAX_PATH_GAP = 2;
const covers = (t: number[], until: number) => {
  let gap = 0;
  for (let m = 0; m <= until; m++) {
    gap = m < t.length / 2 && t[2 * m]! >= 0 ? 0 : gap + 1;
    if (gap > MAX_PATH_GAP) return false;
  }
  return true;
};

export function rolePosition(
  pos: PositionsFile,
  side: Side,
  lane: Lane,
  minute: number,
  salt: string | number,
  /** the last minute the champion will be shown at (the sim's length) */
  until = minute,
): MapPoint {
  const all = pos.tracks?.[`${side}|${lane}`];
  if (all?.length) {
    // Only real games with samples all the way to this one's end (see `covers`). If none lasted that long, a
    // path with samples up to this minute (the champion switches path, late in a very long game).
    const whole = all.filter((t) => covers(t, until));
    const sofar = all.filter((t) => covers(t, minute));
    const tracks = whole.length ? whole : sofar.length ? sofar : all;
    const t = tracks[hash(salt, side, lane) % tracks.length]!;
    const n = t.length / 2;
    for (let dm = 0; dm < n; dm++)
      for (const m of dm ? [minute - dm, minute + dm] : [Math.min(minute, n - 1)]) {
        if (m < 0 || m >= n || t[2 * m]! < 0) continue;
        return { x: t[2 * m]!, y: t[2 * m + 1]! };
      }
  }
  for (let dm = 0; dm <= 45; dm++) {
    for (const m of dm ? [minute - dm, minute + dm] : [minute]) {
      const pts = pos.roles[`${side}|${lane}|${m}`];
      if (pts && pts.length >= 2) {
        const i = hash(salt, side, lane, m) % (pts.length / 2);
        return { x: pts[2 * i]!, y: pts[2 * i + 1]! };
      }
    }
  }
  const nexus = pos.structures.find((s) => s.type === "nexus" && s.side === side);
  return { x: nexus?.x ?? 7400, y: nexus?.y ?? 7400 };
}

/** Where a play happens on the map. */
export function playLocation(pos: PositionsFile, e: SimEvent, salt: string | number): MapPoint | undefined {
  if (!e.kind) return undefined;
  if (e.kind === "kill") {
    const pts = pos.deaths[String(Math.min(45, e.minute))] ?? pos.deaths["20"];
    if (!pts?.length) return undefined;
    const i = hash(salt, e.minute, e.victim ?? "") % (pts.length / 2);
    return { x: pts[2 * i]!, y: pts[2 * i + 1]! };
  }
  const pit = OBJECTIVE_PIT[e.kind];
  if (pit) return pos.objectives[pit];
  // Structures: the last one in the list is where the play ends up.
  const id = e.structures?.at(-1);
  const s = id ? pos.structures.find((x) => x.id === id) : undefined;
  return s ? { x: s.x, y: s.y } : undefined;
}

const jitter = (p: MapPoint, salt: string | number, r = 450): MapPoint => {
  const a = (hash(salt, "a") % 360) * (Math.PI / 180);
  const d = (hash(salt, "d") % 1000) / 1000;
  return { x: p.x + Math.cos(a) * r * d, y: p.y + Math.sin(a) * r * d };
};

/**
 * The minimap after `shown` events of the sim have played (0 = game start).
 * The newest shown event is "the play": its champions gather where it happens.
 */
export function minimapFrame(pos: PositionsFile, d: DraftState, events: SimEvent[], shown: number, seed: number): MinimapFrame {
  const done = events.slice(0, shown);
  const current = done.at(-1);
  const minute = current?.minute ?? 0;
  const end = events.at(-1)?.minute ?? minute;
  const destroyed = new Set(done.flatMap((e) => e.structures ?? []));

  const champions: MapChampion[] = [];
  for (const side of ["blue", "red"] as Side[])
    for (const lane of LANES) {
      const champ = d.teams[side].picks[lane];
      if (!champ) continue;
      const p = rolePosition(pos, side, lane, minute, `${seed}|${champ}`, end);
      champions.push({ champ, side, lane, x: p.x, y: p.y, alive: true, active: false });
    }

  const at = current ? playLocation(pos, current, seed) : undefined;
  if (!current || !at || !current.kind) return { minute, champions, destroyed };
  const play: MapPlay = { kind: current.kind, side: current.side, x: at.x, y: at.y };
  const move = (c: MapChampion, i: number, r?: number) => {
    const p = jitter(at, `${seed}|${shown}|${c.champ}|${i}`, r);
    c.x = p.x;
    c.y = p.y;
    c.active = true;
  };
  const enemy: Side = current.side === "blue" ? "red" : "blue";
  const team = (s: Side) => champions.filter((c) => c.side === s);

  if (current.kind === "kill") {
    // Killer, victim and a teammate or two from each side skirmish at the death spot.
    const killer = champions.find((c) => c.champ === current.killer && c.side === current.side);
    const victim = champions.find((c) => c.champ === current.victim && c.side === enemy);
    const extra = (s: Side, not?: MapChampion) =>
      team(s)
        .filter((c) => c !== not)
        .sort((a, b) => hash(seed, shown, a.champ) - hash(seed, shown, b.champ))
        .slice(0, 1 + (hash(seed, shown, s) % 2));
    [killer, ...extra(current.side, killer)].forEach((c, i) => c && move(c, i));
    [victim, ...extra(enemy, victim)].forEach((c, i) => c && move(c, i + 5));
    if (victim) {
      victim.alive = false;
      victim.x = at.x;
      victim.y = at.y;
    }
  } else if (current.kind === "inhibitor" || current.kind === "nexus") {
    team(current.side).forEach((c, i) => move(c, i, 900));
  } else {
    // Objectives and towers: the securing team's jungler plus two more, and the enemy jungler contesting.
    const jg = (s: Side) => champions.find((c) => c.side === s && c.lane === "jungle");
    const helpers = team(current.side)
      .filter((c) => c.lane !== "jungle")
      .sort((a, b) => hash(seed, shown, a.champ) - hash(seed, shown, b.champ))
      .slice(0, 2);
    [jg(current.side), ...helpers].forEach((c, i) => c && move(c, i, 600));
    const contest = jg(enemy);
    if (contest && current.kind !== "tower") move(contest, 9, 1100);
  }
  return { minute, champions, destroyed, play };
}

/** Map units → 0..1 minimap fractions (y flipped: Riot y grows upward). */
export function toMinimap(pos: PositionsFile, p: MapPoint): { left: number; top: number } {
  const { min, max } = pos.map;
  return {
    left: Math.min(1, Math.max(0, (p.x - min.x) / (max.x - min.x))),
    top: Math.min(1, Math.max(0, 1 - (p.y - min.y) / (max.y - min.y))),
  };
}

/** An objective that can be up on the map, by its minimap icon. */
export type LiveObjective = "dragon" | "elder" | "grubs" | "herald" | "baron";
/** Where each live objective sits (`PositionsFile.objectives` keys); Elder uses the Dragon pit. */
export const LIVE_OBJECTIVE_PIT: Record<LiveObjective, string> = {
  dragon: "dragon",
  elder: "dragon",
  grubs: "voidGrubs",
  herald: "riftHerald",
  baron: "baron",
};
/** Spawn rules (minutes), as in the current game. */
export const SPAWN = {
  dragon: 5,
  dragonRespawn: 5,
  elderAfterSoul: 6,
  grubs: 6,
  /** Grubs leave the pit for the Herald */
  grubsGone: 15,
  herald: 15,
  /** the Herald leaves when Baron spawns */
  heraldGone: 25,
  baron: 25,
  baronRespawn: 6,
} as const;

/**
 * The objectives up on the map at `minute`, after the first `shown` sim events have played: spawned by the
 * game's timers and not taken yet. Drakes respawn 5 minutes after a take until a team has four (its Soul);
 * then the Elder Dragon comes 6 minutes later and every 6 minutes after each Elder (the sim's Dragon events
 * after a Soul are Elders). Void Grubs stay until their last take or 15:00, the Herald until taken or Baron
 * spawns at 25:00, Baron respawns 6 minutes after a take. An objective the sim takes a
 * little before its usual spawn shows from the minute it's taken.
 */
export function liveObjectives(events: SimEvent[], shown: number, minute: number): LiveObjective[] {
  const done = events.slice(0, shown);
  const takes = (kind: SimEvent["kind"]) => done.filter((e) => e.kind === kind);
  const up: LiveObjective[] = [];

  // Drakes and the Elder.
  const drakes = { blue: 0, red: 0 };
  let nextDrake: number = SPAWN.dragon;
  let soulAt: number | undefined;
  let nextElder = Infinity;
  for (const e of takes("dragon")) {
    if (soulAt === undefined) {
      if (++drakes[e.side] === 4) {
        soulAt = e.minute;
        nextElder = e.minute + SPAWN.elderAfterSoul;
      }
      nextDrake = e.minute + SPAWN.dragonRespawn;
    } else nextElder = e.minute + SPAWN.elderAfterSoul;
  }
  const upcoming = (kind: SimEvent["kind"]) => events.slice(shown).find((e) => e.kind === kind);
  const nextTake = upcoming("dragon");
  if (soulAt === undefined) {
    if (minute >= Math.min(nextDrake, nextTake?.minute ?? Infinity)) up.push("dragon");
  } else if (minute >= Math.min(nextElder, nextTake?.minute ?? Infinity)) up.push("elder");

  // Void Grubs: from 6:00 until their last take, or until the Herald replaces them.
  const grubsLeft = takes("grubs").length === 0 || !!upcoming("grubs");
  const firstGrubs = upcoming("grubs")?.minute ?? Infinity;
  if (grubsLeft && minute < SPAWN.grubsGone && minute >= Math.min(SPAWN.grubs, firstGrubs)) up.push("grubs");

  // The Herald: once, until taken or Baron spawns.
  const once = (kind: SimEvent["kind"], spawn: number, gone = Infinity) =>
    takes(kind).length === 0 && minute < gone && minute >= Math.min(spawn, upcoming(kind)?.minute ?? Infinity);
  if (once("herald", SPAWN.herald, SPAWN.heraldGone)) up.push("herald");

  // Baron: 25:00, then 6 minutes after each take.
  const lastBaron = takes("baron").at(-1);
  const nextBaron = lastBaron ? lastBaron.minute + SPAWN.baronRespawn : SPAWN.baron;
  if (minute >= Math.min(nextBaron, upcoming("baron")?.minute ?? Infinity)) up.push("baron");
  return up;
}
