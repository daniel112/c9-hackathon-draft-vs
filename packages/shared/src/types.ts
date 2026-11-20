/** GRID character_id (string). Names are display-only. */
export type ChampId = string;
export type Side = "blue" | "red";
export const LANES = ["top", "jungle", "mid", "bot", "support"] as const;
export type Lane = (typeof LANES)[number];

// ---------- stats.json (written by the pipeline, read by the app) ----------

export interface ChampionInfo {
  id: ChampId;
  name: string;
}

/** One champion in one lane on one patch. */
export interface ChampLaneRow {
  champ: ChampId;
  patch: string;
  lane: Lane;
  games: number;
  wins: number;
}

/** Same lane, opposite teams. Always stored with a < b (string order); aWins = wins for a. */
export interface LaneMatchupRow {
  lane: Lane;
  a: ChampId;
  b: ChampId;
  patch: string;
  games: number;
  aWins: number;
}

/** Two champions on the same team, a < b. */
export interface SynergyRow {
  a: ChampId;
  b: ChampId;
  patch: string;
  games: number;
  wins: number;
}

/** From event files (draftActions). Optional: missing when the pipeline runs with --meta-only. */
export interface DraftRow {
  champ: ChampId;
  patch: string;
  /** games this champion was banned in */
  bans: number;
  /** times it was the first pick of the draft (always 0 for solo queue: pick order isn't in match data) */
  firstPicks: number;
}

/** A pro team (GRID team_id). Only in GRID stats. */
export interface TeamInfo {
  id: string;
  name: string;
  games: number;
  wins: number;
}

/**
 * One team's history with one champion, all patches (a team's comfort picks outlast patches).
 * games/wins: the team played it. vsGames/vsWins: the opponent played it (wins = this team won).
 */
export interface TeamChampRow {
  team: string;
  champ: ChampId;
  games: number;
  wins: number;
  vsGames: number;
  vsWins: number;
}

export interface StatsFile {
  version: 1;
  /** Where the counts came from. Missing in older files means "grid". */
  source?: "grid" | "soloq";
  /** Free-form details about the source (region, tiers, crawl dates). Display only. */
  sourceInfo?: Record<string, string | number>;
  generatedAt: string;
  /** Sorted oldest → newest. */
  patches: string[];
  /** Finished games per patch. */
  gamesByPatch: Record<string, number>;
  totalGames: number;
  sides: Record<Side, { games: number; wins: number }>;
  champions: ChampionInfo[];
  champLane: ChampLaneRow[];
  laneMatchups: LaneMatchupRow[];
  synergy: SynergyRow[];
  draft: DraftRow[];
  /** Pro teams and their champion history (GRID only; missing for solo queue). */
  teams?: TeamInfo[];
  teamChamps?: TeamChampRow[];
}

// ---------- draft ----------

export type DraftActionType = "ban" | "pick";

export interface DraftStep {
  index: number;
  side: Side;
  type: DraftActionType;
}

export interface TeamDraft {
  bans: ChampId[];
  /** champions in the order this team picked them (no lanes; that's how pro draft works) */
  order: ChampId[];
  /**
   * Lane assignment. During the draft it's a provisional best-fit assignment (see autoLanes),
   * hidden from players and only used for scoring/AI. Players set it in the trading phase.
   */
  picks: Partial<Record<Lane, ChampId>>;
}

export interface DraftState {
  patch: string;
  /** which side the human (player 1) controls */
  playerSide: Side;
  step: number;
  teams: Record<Side, TeamDraft>;
  /** champions no longer available (picked or banned by anyone) */
  taken: ChampId[];
  /** Pro draft: the pro team (GRID team_id) each side plays as. Its history adjusts that side's score. */
  teamIds?: Partial<Record<Side, string>>;
}

// ---------- scoring & sim ----------

export interface ScoreBreakdown {
  champStrength: number;
  laneMatchups: number;
  synergy: number;
  side: number;
  /** Pro draft only: how this team has done with its picks' opponents (0 without a team) */
  teamHistory: number;
  total: number;
}

export interface DraftResult {
  blue: ScoreBreakdown;
  red: ScoreBreakdown;
  /** P(blue wins) from the score gap */
  blueWinChance: number;
}

export interface SimEvent {
  minute: number;
  side: Side;
  text: string;
}

export interface SimResult {
  seed: number;
  winner: Side;
  durationMin: number;
  events: SimEvent[];
  kills: Record<Side, number>;
}
