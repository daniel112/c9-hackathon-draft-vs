import type { ChampId, DraftState, Side, SimEvent, SimEventKind, SimResult } from "./types";
import { LANES } from "./types";
import type { StatsIndex } from "./stats";
import { createRng } from "./rng";

type TowerLane = "top" | "mid" | "bot";
const TOWER_LANES: TowerLane[] = ["top", "mid", "bot"];

/**
 * Highlight-reel simulation. The draft sets the odds (blueWinChance); the seeded RNG
 * decides how the game plays out, so upsets happen but good drafts win more often.
 * Events carry structured details (who, which objective, which structures) for the minimap.
 *
 * TODO(pipeline): replace the flat per-phase strength with real early/mid/late power
 * from champion gold-lead curves at 10/15/20 min, and event frequencies from the feeds.
 */
export function simulateGame(idx: StatsIndex, d: DraftState, blueWinChance: number, seed?: number): SimResult {
  const rng = createRng(seed);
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
  /** Chance blue wins an exchange: draft odds, nudged by the current gold lead. */
  const pBlue = () => clamp(blueWinChance + goldLead * 0.02, 0.1, 0.9);
  const roll = (): Side => (rng.next() < pBlue() ? "blue" : "red");

  const fight = (minute: number) => {
    const s = roll();
    kills[s]++;
    goldLead += s === "blue" ? 0.4 : -0.4;
    const killer = champIdOf(s);
    const victim = champIdOf(other(s));
    events.push({ minute, side: s, kind: "kill", killer, victim, text: `${idx.name(killer)} takes down ${idx.name(victim)}` });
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

  // Early (0–14)
  fight(2 + rng.int(4));
  objective(6, "grubs", "Void Grubs", 0.6);
  objective(6 + rng.int(3), "dragon", "the first Drake", 0.4);
  for (let i = 0; i < 2 + rng.int(3); i++) fight(7 + rng.int(7));
  // Mid (14–25)
  tower(14 + rng.int(3), "takes the first Tower");
  objective(15 + rng.int(4), "herald", "Rift Herald", 0.5);
  for (let i = 0; i < 3 + rng.int(4); i++) fight(15 + rng.int(10));
  for (let i = 0; i < 1 + rng.int(3); i++) tower(16 + rng.int(9));
  objective(19 + rng.int(4), "dragon", "a Drake", 0.4);
  objective(21 + rng.int(4), "atakhan", "Atakhan", 0.8);
  // Late (25+)
  for (let i = 0; i < 2 + rng.int(4); i++) fight(25 + rng.int(8));
  for (let i = 0; i < 1 + rng.int(2); i++) tower(25 + rng.int(6));
  objective(26 + rng.int(6), "baron", "Baron Nashor", 1.5);

  // Final push: the gold lead built up in the sim matters more than in single exchanges.
  const pFinal = clamp(blueWinChance + goldLead * 0.05, 0.03, 0.97);
  const winner: Side = rng.next() < pFinal ? "blue" : "red";
  const loser = other(winner);
  events.sort((a, b) => a.minute - b.minute);
  const lastMinute = events.at(-1)?.minute ?? 25;
  const durationMin = Math.max(lastMinute + 2, 28 + rng.int(10));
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
