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
  /** Pro draft: the team's record against the enemy's champions */
  teamHistory: number;
}

export const DEFAULT_WEIGHTS: ScoringWeights = {
  champStrength: 1,
  laneMatchups: 1,
  synergy: 0.3,
  side: 1,
  offRolePenalty: 4,
  offRoleMinGames: 10,
  winChanceScale: 20,
  teamHistory: 0.5,
};

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
const pts = (wr: number) => (wr - 0.5) * 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Score one side. Works on partial drafts (empty lanes count 0). Centered on 50.
 * With a pro team, champion strength uses that team's record on its picks (comfort picks),
 * and Team history adds its record against the enemy's picks.
 */
export function scoreTeam(
  idx: StatsIndex,
  side: Side,
  mine: TeamDraft,
  theirs: TeamDraft,
  w: ScoringWeights = DEFAULT_WEIGHTS,
  team?: string,
): ScoreBreakdown {
  let champStrength = 0;
  let laneMatchups = 0;
  let synergy = 0;
  const picked = LANES.flatMap((l) => (mine.picks[l] ? [[l, mine.picks[l]!] as [Lane, string]] : []));

  for (const [lane, champ] of picked) {
    champStrength += pts(team ? idx.teamWinRate(team, champ, lane) : idx.winRate(champ, lane));
    if (idx.roleGames(champ, lane) < w.offRoleMinGames) champStrength -= w.offRolePenalty;
    const opp = theirs.picks[lane];
    if (opp) laneMatchups += pts(idx.laneMatchup(lane, champ, opp).wr);
  }
  for (let i = 0; i < picked.length; i++)
    for (let j = i + 1; j < picked.length; j++)
      synergy += pts(idx.synergyOf(picked[i]![1], picked[j]![1]).wr);

  let teamHistory = 0;
  if (team) for (const l of LANES) if (theirs.picks[l]) teamHistory += pts(idx.teamVsRate(team, theirs.picks[l]!));

  // Half the side's edge (the other half is the opponent's own edge on its side), per team when there is one.
  const sideBonus = idx.sideEdge(side, team).edge * 100;
  const parts = {
    champStrength: champStrength * w.champStrength,
    laneMatchups: laneMatchups * w.laneMatchups,
    synergy: synergy * w.synergy,
    side: sideBonus * w.side * 0.5,
    teamHistory: teamHistory * w.teamHistory,
  };
  const total = 50 + parts.champStrength + parts.laneMatchups + parts.synergy + parts.side + parts.teamHistory;
  return {
    champStrength: round1(parts.champStrength),
    laneMatchups: round1(parts.laneMatchups),
    synergy: round1(parts.synergy),
    side: round1(parts.side),
    teamHistory: round1(parts.teamHistory),
    total: round1(total),
  };
}

export function scoreDraft(idx: StatsIndex, d: DraftState, w: ScoringWeights = DEFAULT_WEIGHTS): DraftResult {
  const blue = scoreTeam(idx, "blue", d.teams.blue, d.teams.red, w, d.teamIds?.blue);
  const red = scoreTeam(idx, "red", d.teams.red, d.teams.blue, w, d.teamIds?.red);
  const blueWinChance = 1 / (1 + Math.exp(-(blue.total - red.total) / w.winChanceScale));
  return { blue, red, blueWinChance };
}

/** One side's score in a draft, including its pro team if any. */
export const scoreSide = (idx: StatsIndex, d: DraftState, side: Side, w: ScoringWeights = DEFAULT_WEIGHTS) =>
  scoreTeam(idx, side, d.teams[side], d.teams[other(side)], w, d.teamIds?.[side]);

export const scoreGap = (idx: StatsIndex, d: DraftState, side: Side) => {
  const r = scoreDraft(idx, d);
  return r[side].total - r[other(side)].total;
};
