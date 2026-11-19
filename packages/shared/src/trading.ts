/**
 * Trading phase (pro flex swaps).
 *
 * Pro teams pick in a fixed order, then trade champions between their own players once
 * all ten champions are locked in. Trades must finish before 20 seconds remain on the
 * 60-second timer, so players have time to set runes and Summoner Spells.
 *
 * In Draft VS a trade is a swap of two champions between lanes on the same team.
 */
import type { ChampId, DraftState, Lane, Side } from "./types";
import { LANES } from "./types";
import { isDraftDone } from "./draft";
import { scoreDraft, scoreTeam } from "./scoring";
import type { StatsIndex } from "./stats";
import type { AiLevel } from "./ai";

/** Whole trading phase, in seconds. */
export const TRADE_PHASE_SECONDS = 60;
/** Trades close when this many seconds remain (runes and Summoner Spells). */
export const TRADE_LOCK_SECONDS = 20;

export const tradesOpen = (secondsLeft: number) => secondsLeft > TRADE_LOCK_SECONDS;

/** Swap the champions in two lanes of one team. Only allowed once the draft is complete. */
export function swapLanes(d: DraftState, side: Side, a: Lane, b: Lane): DraftState {
  if (!isDraftDone(d)) throw new Error("trades only happen after all ten champions are locked in");
  if (a === b) return d;
  const picks = d.teams[side].picks;
  const ca = picks[a];
  const cb = picks[b];
  if (!ca || !cb) throw new Error("both lanes need a champion");
  return {
    ...d,
    teams: { ...d.teams, [side]: { ...d.teams[side], picks: { ...picks, [a]: cb, [b]: ca } } },
  };
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

export interface TradeMove {
  champ: ChampId;
  from: Lane;
  to: Lane;
}

/**
 * The AI's trades: try all 120 lane assignments of its five champions.
 * easy: keeps the lanes it picked. normal: best own score. hard: best score gap (also plays the matchups).
 * Only changes anything if it gains more than 0.5 points, so it doesn't shuffle for noise.
 */
export function aiTrade(idx: StatsIndex, d: DraftState, side: Side, level: AiLevel): { draft: DraftState; moves: TradeMove[] } {
  if (level === "easy" || !isDraftDone(d)) return { draft: d, moves: [] };
  const enemy: Side = side === "blue" ? "red" : "blue";
  const champs = LANES.map((l) => d.teams[side].picks[l]!);
  const value = (picks: DraftState["teams"]["blue"]["picks"]) => {
    const next = { ...d, teams: { ...d.teams, [side]: { ...d.teams[side], picks } } };
    if (level === "normal") return scoreTeam(idx, side, next.teams[side], next.teams[enemy]).total;
    const r = scoreDraft(idx, next);
    return r[side].total - r[enemy].total;
  };

  const current = value(d.teams[side].picks);
  let best = d.teams[side].picks;
  let bestValue = current;
  for (const perm of permutations(champs)) {
    const picks = Object.fromEntries(LANES.map((l, i) => [l, perm[i]!])) as Record<Lane, ChampId>;
    const v = value(picks);
    if (v > bestValue) {
      best = picks;
      bestValue = v;
    }
  }
  if (bestValue - current <= 0.5) return { draft: d, moves: [] };

  const moves: TradeMove[] = [];
  for (const to of LANES) {
    const champ = best[to]!;
    const from = LANES.find((l) => d.teams[side].picks[l] === champ)!;
    if (from !== to) moves.push({ champ, from, to });
  }
  return { draft: { ...d, teams: { ...d.teams, [side]: { ...d.teams[side], picks: best } } }, moves };
}
