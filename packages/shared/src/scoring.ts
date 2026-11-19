import type { DraftResult, DraftState, Lane, ScoreBreakdown, Side, TeamDraft } from "./types";
import { LANES } from "./types";
import type { StatsIndex } from "./stats";

export interface ScoringWeights {
  champStrength: number;
  laneMatchups: number;
  synergy: number;
  side: number;
  /** points lost for a champion with almost no pro games in its lane */
  offRolePenalty: number;
  offRoleMinGames: number;
  /** score gap that maps to ~73% win chance (logistic scale) */
  winChanceScale: number;
}

export const DEFAULT_WEIGHTS: ScoringWeights = {
  champStrength: 1,
  laneMatchups: 1,
  synergy: 0.3,
  side: 1,
  offRolePenalty: 4,
  offRoleMinGames: 10,
  winChanceScale: 20,
};

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
const pts = (wr: number) => (wr - 0.5) * 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Score one side. Works on partial drafts (empty lanes count 0). Centered on 50. */
export function scoreTeam(
  idx: StatsIndex,
  side: Side,
  mine: TeamDraft,
  theirs: TeamDraft,
  w: ScoringWeights = DEFAULT_WEIGHTS,
): ScoreBreakdown {
  let champStrength = 0;
  let laneMatchups = 0;
  let synergy = 0;
  const picked = LANES.flatMap((l) => (mine.picks[l] ? [[l, mine.picks[l]!] as [Lane, string]] : []));

  for (const [lane, champ] of picked) {
    champStrength += pts(idx.winRate(champ, lane));
    if (idx.roleGames(champ, lane) < w.offRoleMinGames) champStrength -= w.offRolePenalty;
    const opp = theirs.picks[lane];
    if (opp) laneMatchups += pts(idx.laneMatchup(lane, champ, opp).wr);
  }
  for (let i = 0; i < picked.length; i++)
    for (let j = i + 1; j < picked.length; j++)
      synergy += pts(idx.synergyOf(picked[i]![1], picked[j]![1]).wr);

  const sideBonus = side === "blue" ? pts(idx.sideWr) : -pts(idx.sideWr);
  const parts = {
    champStrength: champStrength * w.champStrength,
    laneMatchups: laneMatchups * w.laneMatchups,
    synergy: synergy * w.synergy,
    side: sideBonus * w.side * 0.5,
  };
  const total = 50 + parts.champStrength + parts.laneMatchups + parts.synergy + parts.side;
  return {
    champStrength: round1(parts.champStrength),
    laneMatchups: round1(parts.laneMatchups),
    synergy: round1(parts.synergy),
    side: round1(parts.side),
    total: round1(total),
  };
}

export function scoreDraft(idx: StatsIndex, d: DraftState, w: ScoringWeights = DEFAULT_WEIGHTS): DraftResult {
  const blue = scoreTeam(idx, "blue", d.teams.blue, d.teams.red, w);
  const red = scoreTeam(idx, "red", d.teams.red, d.teams.blue, w);
  const blueWinChance = 1 / (1 + Math.exp(-(blue.total - red.total) / w.winChanceScale));
  return { blue, red, blueWinChance };
}

export const scoreGap = (idx: StatsIndex, d: DraftState, side: Side) => {
  const r = scoreDraft(idx, d);
  return r[side].total - r[other(side)].total;
};
