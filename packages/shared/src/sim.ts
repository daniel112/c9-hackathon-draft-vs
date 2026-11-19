import type { DraftState, Side, SimEvent, SimResult } from "./types";
import { LANES } from "./types";
import type { StatsIndex } from "./stats";
import { createRng } from "./rng";

/**
 * Highlight-reel simulation. The draft sets the odds (blueWinChance); the seeded RNG
 * decides how the game plays out, so upsets happen but good drafts win more often.
 *
 * TODO(pipeline): replace the flat per-phase strength with real early/mid/late power
 * from champion gold-lead curves at 10/15/20 min, and event frequencies from the feeds.
 */
export function simulateGame(idx: StatsIndex, d: DraftState, blueWinChance: number, seed?: number): SimResult {
  const rng = createRng(seed);
  const events: SimEvent[] = [];
  const kills: Record<Side, number> = { blue: 0, red: 0 };
  let goldLead = 0; // blue minus red, in thousands

  const champOf = (side: Side) => {
    const picks = LANES.map((l) => d.teams[side].picks[l]).filter((c): c is string => !!c);
    return idx.name(rng.pick(picks.length ? picks : ["?"]));
  };
  const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
  /** Chance blue wins an exchange: draft odds, nudged by the current gold lead. */
  const pBlue = () => clamp(blueWinChance + goldLead * 0.02, 0.1, 0.9);
  const roll = (): Side => (rng.next() < pBlue() ? "blue" : "red");

  const fight = (minute: number) => {
    const s = roll();
    kills[s]++;
    goldLead += s === "blue" ? 0.4 : -0.4;
    events.push({ minute, side: s, text: `${champOf(s)} takes down ${champOf(other(s))}` });
  };
  const objective = (minute: number, name: string, gold: number) => {
    const s = roll();
    goldLead += s === "blue" ? gold : -gold;
    events.push({ minute, side: s, text: `${champOf(s)} secures ${name}` });
  };

  // Early (0–14)
  fight(2 + rng.int(4));
  objective(6, "Void Grubs", 0.6);
  objective(6 + rng.int(3), "the first Drake", 0.4);
  for (let i = 0; i < 2 + rng.int(3); i++) fight(7 + rng.int(7));
  // Mid (14–25)
  objective(14 + rng.int(3), "the first Tower", 0.8);
  objective(15 + rng.int(4), "Rift Herald", 0.5);
  for (let i = 0; i < 3 + rng.int(4); i++) fight(15 + rng.int(10));
  objective(19 + rng.int(4), "a Drake", 0.4);
  objective(21 + rng.int(4), "Atakhan", 0.8);
  // Late (25+)
  for (let i = 0; i < 2 + rng.int(4); i++) fight(25 + rng.int(8));
  objective(26 + rng.int(6), "Baron Nashor", 1.5);

  // Final push: the gold lead built up in the sim matters more than in single exchanges.
  const pFinal = clamp(blueWinChance + goldLead * 0.05, 0.03, 0.97);
  const winner: Side = rng.next() < pFinal ? "blue" : "red";
  events.sort((a, b) => a.minute - b.minute);
  const lastMinute = events.at(-1)?.minute ?? 25;
  const durationMin = Math.max(lastMinute + 2, 28 + rng.int(10));
  events.push({ minute: durationMin - 1, side: winner, text: `${champOf(winner)} leads the push into the Inhibitor` });
  events.push({ minute: durationMin, side: winner, text: `${winner === "blue" ? "Blue" : "Red"} side destroys the Nexus` });

  return { seed: rng.seed, winner, durationMin, events, kills };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
