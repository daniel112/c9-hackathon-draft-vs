/**
 * Provisional lanes during the draft. Pro draft has no lanes until the trading phase, but scoring
 * and the AI need them, so each team's champions are fitted to the lanes pros play them in most.
 * Players never see this assignment until trading starts; it's then their starting arrangement.
 */
import type { ChampId, DraftState, Lane } from "./types";
import { LANES } from "./types";
import { applyAction, currentStep } from "./draft";
import type { StatsIndex } from "./stats";

function permutations<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [[...xs]];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}
const LANE_PERMS = permutations(LANES);

/** Best-fit lanes for up to 5 champions: maximises Σ log P(lane | champion) from pro role history. */
export function autoLanes(idx: StatsIndex, champs: readonly ChampId[]): Partial<Record<Lane, ChampId>> {
  const fit = champs.map((c) => {
    const total = LANES.reduce((s, l) => s + idx.roleGames(c, l), 0);
    return Object.fromEntries(LANES.map((l) => [l, Math.log((idx.roleGames(c, l) + 1) / (total + LANES.length))])) as Record<
      Lane,
      number
    >;
  });
  let best: Lane[] = LANES.slice(0, champs.length);
  let bestValue = -Infinity;
  for (const perm of LANE_PERMS) {
    let v = 0;
    for (let i = 0; i < champs.length; i++) v += fit[i]![perm[i]!];
    if (v > bestValue + 1e-9) {
      bestValue = v;
      best = perm;
    }
  }
  return Object.fromEntries(champs.map((c, i) => [best[i]!, c]));
}

/** Apply the current step; for a pick, re-fit that team's provisional lanes. */
export function pickChampion(idx: StatsIndex, d: DraftState, champ: ChampId): DraftState {
  const step = currentStep(d);
  const next = applyAction(d, champ);
  if (!step || step.type !== "pick") return next;
  const team = next.teams[step.side];
  return { ...next, teams: { ...next.teams, [step.side]: { ...team, picks: autoLanes(idx, team.order) } } };
}
