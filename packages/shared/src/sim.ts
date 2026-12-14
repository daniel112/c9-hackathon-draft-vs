import type { ChampId, DraftState, GameTempo, Lane, Side, SimEvent, SimEventKind, SimResult, TempoObjective } from "./types";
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
/** The order objective kinds are scheduled in (they draw from the RNG, so the order keeps replays the same). */
const OBJECTIVE_ORDER: TempoObjective[] = ["grubs", "dragon", "herald", "baron", "elder", "tower"];
/** Minutes before the same objective can be taken again. */
const RESPAWN_MIN: Partial<Record<TempoObjective, number>> = { dragon: 5, elder: 6, baron: 6, grubs: 1, herald: 1 };
/** How each objective shows in the play-by-play, and its gold (thousands). */
const OBJECTIVE_PLAY: Record<Exclude<TempoObjective, "tower">, { kind: SimEventKind; name: string; first?: string; gold: number }> = {
  grubs: { kind: "grubs", name: "Void Grubs", gold: 0.6 },
  dragon: { kind: "dragon", name: "a Drake", first: "the first Drake", gold: 0.4 },
  elder: { kind: "dragon", name: "the Elder Dragon", gold: 1.5 },
  herald: { kind: "herald", name: "Rift Herald", gold: 0.5 },
  baron: { kind: "baron", name: "Baron Nashor", gold: 1.5 },
};
/** Minutes after a Dragon Soul (and after each Elder) before the Elder Dragon spawns. */
export const ELDER_AFTER_SOUL = 6;
/**
 * Rough share of a pro team's kills by role (carries get the most), for who is credited with each kill.
 * An approximation, not measured from the GRID data.
 */
const KILL_SHARE: Record<Lane, number> = { top: 0.18, jungle: 0.17, mid: 0.24, bot: 0.31, support: 0.1 };

/** How well a champion played in the simulated game: kills ×3 + assists ×1.5 − deaths + objectives and towers. */
export const performance = (l: { kills: number; deaths: number; assists: number; objectives: number }) =>
  l.kills * 3 + l.assists * 1.5 - l.deaths + l.objectives;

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
  // Each champion's game: kills, deaths, assists and objectives (towers included) it's credited with.
  const lines = new Map<ChampId, { side: Side; lane: Lane; kills: number; deaths: number; assists: number; objectives: number }>();
  for (const side of ["blue", "red"] as const)
    for (const lane of LANES) {
      const c = d.teams[side].picks[lane];
      if (c) lines.set(c, { side, lane, kills: 0, deaths: 0, assists: 0, objectives: 0 });
    }
  /** A champion of `side`, weighted toward the roles that get the most kills (`KILL_SHARE`). */
  const killerOf = (side: Side): ChampId => {
    const picks = LANES.filter((l) => d.teams[side].picks[l]);
    if (!picks.length) return "?";
    let x = rng.next() * picks.reduce((a, l) => a + KILL_SHARE[l], 0);
    for (const l of picks) if ((x -= KILL_SHARE[l]) < 0) return d.teams[side].picks[l]!;
    return d.teams[side].picks[picks.at(-1)!]!;
  };
  /** Credit `n` kills to `side`: each a killer, a victim on the other side and 1–3 assisting teammates. */
  const creditKills = (side: Side, n: number) => {
    const firsts: [ChampId, ChampId][] = [];
    for (let i = 0; i < n; i++) {
      const killer = killerOf(side);
      const victim = champIdOf(other(side));
      const k = lines.get(killer);
      const v = lines.get(victim);
      if (k) k.kills++;
      if (v) v.deaths++;
      const mates = [...lines].filter(([c, l]) => l.side === side && c !== killer);
      for (let a = 1 + rng.int(3); a > 0 && mates.length; a--) mates.splice(rng.int(mates.length), 1)[0]![1].assists++;
      firsts.push([killer, victim]);
    }
    return firsts[0];
  };
  const creditObjective = (champ: ChampId) => {
    const l = lines.get(champ);
    if (l) l.objectives++;
  };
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
    const [killer, victim] = creditKills(s, won) ?? [champIdOf(s), champIdOf(o)];
    creditKills(o, lost);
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
    const by = champIdOf(s);
    creditObjective(by);
    events.push({ minute, side: s, kind, killer: by, text: `${idx.name(by)} secures ${name}` });
  };
  // Drakes stop once a team has four (its Dragon Soul); the Elder Dragon only comes 6 minutes after that and
  // 6 minutes after the last Elder, as in a real game. Takes drawn outside those rules don't happen.
  const drakes: Record<Side, number> = { blue: 0, red: 0 };
  let soulAt: number | undefined;
  let lastElder = -Infinity;
  const drake = (minute: number, first: boolean) => {
    if (soulAt !== undefined) return;
    const o = OBJECTIVE_PLAY.dragon;
    objective(minute, o.kind, first && o.first ? o.first : o.name, o.gold);
    const side = events.at(-1)!.side;
    if (++drakes[side] === 4) soulAt = minute;
  };
  const elder = (minute: number) => {
    if (soulAt === undefined || minute < soulAt + ELDER_AFTER_SOUL || minute < lastElder + ELDER_AFTER_SOUL) return;
    const o = OBJECTIVE_PLAY.elder;
    objective(minute, o.kind, o.name, o.gold);
    lastElder = minute;
  };
  /** The side winning the exchange takes the next tower in a lane that still has one. */
  const tower = (minute: number, label?: string) => {
    const s = roll();
    const enemy = other(s);
    const lanes = TOWER_LANES.filter((l) => nextTier[enemy][l] <= 3);
    if (!lanes.length) return;
    const lane = rng.pick(lanes);
    const tier = nextTier[enemy][lane]++;
    const by = champIdOf(s);
    creditObjective(by);
    goldLead += s === "blue" ? 0.6 : -0.6;
    events.push({
      minute,
      side: s,
      kind: "tower",
      structures: [`${enemy}-turret-${lane}-${tier}`],
      killer: by,
      text: `${idx.name(by)} ${label ?? `takes the ${lane} ${["", "outer", "inner", "inhibitor"][tier]} tower`}`,
    });
  };

  // Game length from real games (with the old fixed script, at least long enough for its Baron).
  const real = tempo.objectives && Object.keys(tempo.objectives).length ? tempo.objectives : undefined;
  const gamesAt = tempo.gamesAt;
  const total = gamesAt[0] || 1;
  const u = rng.next();
  let length = 1;
  while (length < gamesAt.length - 1 && (gamesAt[length + 1] ?? 0) / total > u) length++;
  const plannedEnd = clamp(length, real ? 20 : 28, 45);

  // Every play, scheduled first and then run in time order.
  const plays: { minute: number; run: () => void }[] = [];
  const at = (minute: number, run: (m: number) => void) => plays.push({ minute, run: () => run(minute) });
  if (real) {
    // Objectives and towers at real times: for each kind, its 1st, 2nd, … occurrence happens as often as in
    // real games that had the one before, at a minute drawn from when it really happened (after the previous
    // one plus the respawn time). Anything that would land after the game ends doesn't happen.
    const games = gamesAt[0] || 1;
    for (const kind of OBJECTIVE_ORDER) {
      const list = real[kind] ?? [];
      let prev = -Infinity;
      for (let n = 0; n < list.length; n++) {
        const entry = list[n]!;
        const before = n === 0 ? games : list[n - 1]!.games;
        if (!before || rng.next() >= entry.games / before) break;
        const from = prev + (RESPAWN_MIN[kind] ?? 0);
        const minute = drawMinute(rng.next, entry.minutes, from);
        if (minute === undefined || minute >= plannedEnd - 1) break;
        prev = minute;
        const first = n === 0;
        if (kind === "tower") at(minute, (m) => tower(m, first ? "takes the first Tower" : undefined));
        else if (kind === "dragon") at(minute, (m) => drake(m, first));
        else if (kind === "elder") at(minute, (m) => elder(m));
        else {
          const o = OBJECTIVE_PLAY[kind];
          at(minute, (m) => objective(m, o.kind, first && o.first ? o.first : o.name, o.gold));
        }
      }
    }
  } else {
    // No real timing in these stats: the old fixed script.
    at(6, (m) => objective(m, "grubs", "Void Grubs", 0.6));
    at(6 + rng.int(3), (m) => objective(m, "dragon", "the first Drake", 0.4));
    at(14 + rng.int(3), (m) => tower(m, "takes the first Tower"));
    at(15 + rng.int(4), (m) => objective(m, "herald", "Rift Herald", 0.5));
    for (let i = 0; i < 1 + rng.int(3); i++) at(16 + rng.int(9), (m) => tower(m));
    at(19 + rng.int(4), (m) => objective(m, "dragon", "a Drake", 0.4));
    for (let i = 0; i < 1 + rng.int(2); i++) at(25 + rng.int(6), (m) => tower(m));
    at(26 + rng.int(Math.max(1, plannedEnd - 27)), (m) => objective(m, "baron", "Baron Nashor", 1.5));
  }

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

  // MVP: the best game on the winning team; ACE: the best on the losing team.
  const players = [...lines].map(([champ, l]) => ({ champ, ...l, score: performance(l) }));
  const best = (side: Side) =>
    players.filter((p) => p.side === side).sort((a, b) => b.score - a.score || LANES.indexOf(a.lane) - LANES.indexOf(b.lane))[0]?.champ;
  return { seed: rng.seed, winner, durationMin, events, kills, players, mvp: best(winner), ace: best(loser) };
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

/** A minute drawn from a histogram (index = minute, value = count), at or after `from`; undefined if none. */
function drawMinute(next: () => number, hist: number[], from: number): number | undefined {
  const start = Math.max(0, Math.ceil(from));
  let total = 0;
  for (let m = start; m < hist.length; m++) total += hist[m] ?? 0;
  if (!total) return undefined;
  let x = next() * total;
  for (let m = start; m < hist.length; m++) if ((x -= hist[m] ?? 0) < 0) return m;
  return hist.length - 1;
}
