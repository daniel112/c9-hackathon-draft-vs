import type { ChampId, DraftState, GameTempo, Side, SimEvent, SimEventKind, SimResult } from "./types";
import { LANES } from "./types";
import type { StatsIndex } from "./stats";
import { createRng } from "./rng";

type TowerLane = "top" | "mid" | "bot";
const TOWER_LANES: TowerLane[] = ["top", "mid", "bot"];

/** Used when the stats have no real kill timing (Solo queue, or stats built without the feed pass). */
const FALLBACK_TEMPO: GameTempo = {
  gamesAt: Array(46).fill(100),
  fightsAt: Array(46).fill(55),
  fightSizes: [
    { a: 1, b: 0, count: 50 },
    { a: 2, b: 0, count: 14 },
    { a: 1, b: 1, count: 12 },
    { a: 2, b: 1, count: 8 },
    { a: 3, b: 0, count: 6 },
    { a: 3, b: 1, count: 4 },
    { a: 4, b: 0, count: 3 },
    { a: 4, b: 1, count: 2 },
    { a: 5, b: 0, count: 1 },
  ],
};
/** Gold (thousands) per kill. */
const KILL_GOLD = 0.3;
/** Minutes with fewer real games than this borrow the rate of the last minute that had enough. */
const MIN_GAMES_FOR_RATE = 40;

/**
 * Highlight-reel simulation. The draft sets the odds (blueWinChance); the seeded RNG
 * decides how the game plays out, so upsets happen but good drafts win more often.
 * Fights follow real pro games (`StatsIndex.tempo`): how many start each minute and how they end
 * (1–0 pick-offs to 4–1 teamfights), and the game length is drawn from real game lengths.
 * Objectives and towers are scripted. Every play runs in time order, so the gold lead builds up as it would.
 * Events carry structured details (who, which objective, which structures) for the minimap.
 */
export function simulateGame(idx: StatsIndex, d: DraftState, blueWinChance: number, seed?: number): SimResult {
  const rng = createRng(seed);
  const tempo = idx.tempo ?? FALLBACK_TEMPO;
  const events: SimEvent[] = [];
  const kills: Record<Side, number> = { blue: 0, red: 0 };
  let goldLead = 0; // blue minus red, in thousands
  /** next tower tier to fall per side and lane (1 outer … 3 inhibitor turret, 4 = lane open) */
  const nextTier: Record<Side, Record<TowerLane, number>> = {
    blue: { top: 1, mid: 1, bot: 1 },
    red: { top: 1, mid: 1, bot: 1 },
  };

  const champIdOf = (side: Side): ChampId => {
    const picks = LANES.map((l) => d.teams[side].picks[l]).filter((c): c is string => !!c);
    return rng.pick(picks.length ? picks : ["?"]);
  };
  const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
  // The winner is drawn with exactly the draft's win chance, so a 60% draft wins 60% of games. The game then
  // leans its way: the winner takes each exchange with `lean` (more for a clear favourite, so stomps look like
  // stomps), nudged by the gold lead, so the loser still gets its plays and comebacks.
  const winner: Side = rng.next() < blueWinChance ? "blue" : "red";
  const loser = other(winner);
  const lean = 0.55 + Math.abs(blueWinChance - 0.5) * 0.6;
  const pBlue = () => clamp((winner === "blue" ? lean : 1 - lean) + goldLead * 0.01, 0.1, 0.9);
  const roll = (): Side => (rng.next() < pBlue() ? "blue" : "red");

  /** One fight: `won` kills for the side that comes out ahead, `lost` for the other (a trade when equal). */
  const fight = (minute: number, won: number, lost: number) => {
    const s = roll();
    const o = other(s);
    kills[s] += won;
    kills[o] += lost;
    goldLead += (s === "blue" ? 1 : -1) * (won - lost) * KILL_GOLD;
    const killer = champIdOf(s);
    const victim = champIdOf(o);
    const text =
      won === 1 && lost === 0
        ? `${idx.name(killer)} takes down ${idx.name(victim)}`
        : won === lost
          ? `${idx.name(killer)} and ${idx.name(victim)} trade kills (${won}–${lost})`
          : `${idx.name(killer)} wins a ${won}–${lost} ${won + lost >= 4 ? "teamfight" : "skirmish"}`;
    events.push({ minute, side: s, kind: "kill", killer, victim, kills: { [s]: won, [o]: lost } as Record<Side, number>, text });
  };
  const objective = (minute: number, kind: SimEventKind, name: string, gold: number) => {
    const s = roll();
    goldLead += s === "blue" ? gold : -gold;
    events.push({ minute, side: s, kind, killer: champIdOf(s), text: `${idx.name(champIdOf(s))} secures ${name}` });
  };
  /** The side winning the exchange takes the next tower in a lane that still has one. */
  const tower = (minute: number, label?: string) => {
    const s = roll();
    const enemy = other(s);
    const lanes = TOWER_LANES.filter((l) => nextTier[enemy][l] <= 3);
    if (!lanes.length) return;
    const lane = rng.pick(lanes);
    const tier = nextTier[enemy][lane]++;
    goldLead += s === "blue" ? 0.6 : -0.6;
    events.push({
      minute,
      side: s,
      kind: "tower",
      structures: [`${enemy}-turret-${lane}-${tier}`],
      text: `${idx.name(champIdOf(s))} ${label ?? `takes the ${lane} ${["", "outer", "inner", "inhibitor"][tier]} tower`}`,
    });
  };

  // Game length from real games (at least long enough for the scripted Baron).
  const gamesAt = tempo.gamesAt;
  const total = gamesAt[0] || 1;
  const u = rng.next();
  let length = 1;
  while (length < gamesAt.length - 1 && (gamesAt[length + 1] ?? 0) / total > u) length++;
  const plannedEnd = clamp(length, 28, 45);

  // Every play, scheduled first and then run in time order.
  const plays: { minute: number; run: () => void }[] = [];
  const at = (minute: number, run: (m: number) => void) => plays.push({ minute, run: () => run(minute) });
  at(6, (m) => objective(m, "grubs", "Void Grubs", 0.6));
  at(6 + rng.int(3), (m) => objective(m, "dragon", "the first Drake", 0.4));
  at(14 + rng.int(3), (m) => tower(m, "takes the first Tower"));
  at(15 + rng.int(4), (m) => objective(m, "herald", "Rift Herald", 0.5));
  for (let i = 0; i < 1 + rng.int(3); i++) at(16 + rng.int(9), (m) => tower(m));
  at(19 + rng.int(4), (m) => objective(m, "dragon", "a Drake", 0.4));
  at(21 + rng.int(4), (m) => objective(m, "atakhan", "Atakhan", 0.8));
  for (let i = 0; i < 1 + rng.int(2); i++) at(25 + rng.int(6), (m) => tower(m));
  at(26 + rng.int(Math.max(1, plannedEnd - 27)), (m) => objective(m, "baron", "Baron Nashor", 1.5));

  // Fights: each minute draws how many start from the real rate for that minute of the game.
  const sizes = tempo.fightSizes.length ? tempo.fightSizes : FALLBACK_TEMPO.fightSizes;
  const sizeTotal = sizes.reduce((a, s) => a + s.count, 0);
  const drawSize = () => {
    let x = rng.next() * sizeTotal;
    for (const s of sizes) if ((x -= s.count) < 0) return s;
    return sizes[0]!;
  };
  let rate = 0;
  for (let m = 1; m < plannedEnd - 1; m++) {
    if ((gamesAt[m] ?? 0) >= MIN_GAMES_FOR_RATE) rate = (tempo.fightsAt[m] ?? 0) / gamesAt[m]!;
    for (let n = poisson(rng.next, rate); n > 0; n--) {
      const s = drawSize();
      at(m, (mm) => fight(mm, s.a, s.b));
    }
  }
  plays.sort((a, b) => a.minute - b.minute);
  for (const p of plays) p.run();

  // Final push by the winner.
  const lastMinute = events.at(-1)?.minute ?? 25;
  const durationMin = Math.max(lastMinute + 2, plannedEnd);
  // Push down the most damaged lane: its remaining towers and the inhibitor fall.
  const pushLane = [...TOWER_LANES].sort((a, b) => nextTier[loser][b] - nextTier[loser][a])[0]!;
  const pushed: string[] = [];
  for (let t = nextTier[loser][pushLane]; t <= 3; t++) pushed.push(`${loser}-turret-${pushLane}-${t}`);
  events.push({
    minute: durationMin - 1,
    side: winner,
    kind: "inhibitor",
    structures: [...pushed, `${loser}-inhibitor-${pushLane}`],
    text: `${idx.name(champIdOf(winner))} leads the push into the ${pushLane} Inhibitor`,
  });
  events.push({
    minute: durationMin,
    side: winner,
    kind: "nexus",
    structures: [`${loser}-turret-base-1`, `${loser}-turret-base-2`, `${loser}-nexus`],
    text: `${winner === "blue" ? "Blue" : "Red"} side destroys the Nexus`,
  });

  return { seed: rng.seed, winner, durationMin, events, kills };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A Poisson draw (Knuth): how many fights start in a minute with this average. */
function poisson(next: () => number, mean: number): number {
  if (mean <= 0) return 0;
  const l = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= next();
  } while (p > l);
  return k - 1;
}
