import type { ChampId, DraftState, DraftStep, Lane, Side } from "./types";
import { LANES } from "./types";

const B: Side = "blue";
const R: Side = "red";

/** Pro (tournament) draft order: 20 steps. */
export const DRAFT_ORDER: readonly DraftStep[] = (
  [
    [B, "ban"], [R, "ban"], [B, "ban"], [R, "ban"], [B, "ban"], [R, "ban"],
    [B, "pick"], [R, "pick"], [R, "pick"], [B, "pick"], [B, "pick"], [R, "pick"],
    [R, "ban"], [B, "ban"], [R, "ban"], [B, "ban"],
    [R, "pick"], [B, "pick"], [B, "pick"], [R, "pick"],
  ] as const
).map(([side, type], index) => ({ index, side, type }));

export function newDraft(patch: string, playerSide: Side, teamIds?: Partial<Record<Side, string>>): DraftState {
  return {
    patch,
    playerSide,
    ...(teamIds ? { teamIds } : {}),
    step: 0,
    teams: { blue: { bans: [], order: [], picks: {} }, red: { bans: [], order: [], picks: {} } },
    taken: [],
  };
}

export const currentStep = (d: DraftState): DraftStep | undefined => DRAFT_ORDER[d.step];
export const isDraftDone = (d: DraftState) => d.step >= DRAFT_ORDER.length;
export const openLanes = (d: DraftState, side: Side): Lane[] =>
  LANES.filter((l) => d.teams[side].picks[l] === undefined);

/**
 * Apply the current step. Picks have no lane in pro draft: the champion is added to the team's pick order
 * and put in `lane` (or the first open lane) provisionally. Use pickChampion (lanes.ts) to also re-fit lanes.
 */
export function applyAction(d: DraftState, champ: ChampId, lane?: Lane): DraftState {
  const step = currentStep(d);
  if (!step) throw new Error("draft is finished");
  if (d.taken.includes(champ)) throw new Error(`champion ${champ} is not available`);
  const team = d.teams[step.side];
  const nextTeam =
    step.type === "ban"
      ? { ...team, bans: [...team.bans, champ] }
      : (() => {
          const target = lane ?? LANES.find((l) => team.picks[l] === undefined);
          if (!target || team.picks[target] !== undefined) throw new Error(`lane ${target} not open`);
          return { ...team, order: [...team.order, champ], picks: { ...team.picks, [target]: champ } };
        })();
  return {
    ...d,
    step: d.step + 1,
    teams: { ...d.teams, [step.side]: nextTeam },
    taken: [...d.taken, champ],
  };
}
