/**
 * Draft hints for human players.
 *
 * Ban recommendations: for every champion still available, imagine the enemy picks it next
 * (lanes re-fitted as usual) and measure how much the score gap moves in the enemy's favour.
 * Because scoring includes the enemy's pro team (comfort picks, team history), this naturally
 * recommends banning what *that team* is good at, not just what's strong in general.
 */
import type { ChampId, DraftState, Side } from "./types";
import { autoLanes } from "./lanes";
import { scoreSide } from "./scoring";
import type { StatsIndex } from "./stats";

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");

/** The draft if `side` added `champ` to its picks now (no step change; for "what if" scoring). */
function withPick(idx: StatsIndex, d: DraftState, side: Side, champ: ChampId): DraftState {
  const team = d.teams[side];
  const order = [...team.order, champ];
  return { ...d, teams: { ...d.teams, [side]: { ...team, order, picks: autoLanes(idx, order) } } };
}

const gap = (idx: StatsIndex, d: DraftState, side: Side) => scoreSide(idx, d, side).total - scoreSide(idx, d, other(side)).total;

export interface BanSuggestion {
  champ: ChampId;
  /** how many points the enemy would gain on the score gap by picking it */
  threat: number;
}

/**
 * Best bans for `side` right now: the champions that would help the enemy most if they picked
 * them next. Considers champions with recent games (the pool) that are still available.
 */
export function recommendBans(idx: StatsIndex, d: DraftState, side: Side, count = 3): BanSuggestion[] {
  const enemy = other(side);
  if (d.teams[enemy].order.length >= 5) return [];
  const base = gap(idx, d, enemy);
  const taken = new Set(d.taken);
  return idx
    .pool()
    .filter((c) => !taken.has(c))
    .map((champ) => ({ champ, threat: gap(idx, withPick(idx, d, enemy, champ), enemy) - base }))
    .filter((s) => s.threat > 0)
    .sort((a, b) => b.threat - a.threat)
    .slice(0, count);
}
