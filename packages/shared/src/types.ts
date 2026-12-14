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
  /** Its record on each side (stats files built before this have none: the general side rate is used). */
  sides?: Record<Side, { games: number; wins: number }>;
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
  /** How often kills happen in real games, for the simulated game (GRID only; see `GameTempo`). */
  tempo?: GameTempo;
}

/**
 * Kill timing pooled over all games: no game, team or player in it. A fight is a run of deaths with no
 * gap over `FIGHT_GAP_S` seconds; `a` is the kills of the side that got more, `b` the other side's.
 */
export interface GameTempo {
  /** games still running at each minute (index = minute) */
  gamesAt: number[];
  /** fights starting in each minute */
  fightsAt: number[];
  /** how often each fight result happened */
  fightSizes: { a: number; b: number; count: number }[];
  /**
   * Objective and tower timing: for each kind, one entry per occurrence in a game (1st, 2nd, …): in how many
   * games it happened and a histogram of the minute (index = minute). Towers count both teams' in game order;
   * Void Grubs killed within a minute of each other count as one take.
   */
  objectives?: Partial<Record<TempoObjective, { games: number; minutes: number[] }[]>>;
}

export type TempoObjective = "grubs" | "dragon" | "elder" | "herald" | "baron" | "tower";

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

export type SimEventKind = "kill" | "grubs" | "dragon" | "herald" | "baron" | "tower" | "inhibitor" | "nexus";

export interface SimEvent {
  minute: number;
  /** side that made the play */
  side: Side;
  text: string;
  /** what happened, for the minimap */
  kind?: SimEventKind;
  /** kill: champion ids */
  killer?: ChampId;
  victim?: ChampId;
  /** GRID structure ids destroyed by this event (e.g. "red-turret-top-1", "red-inhibitor-mid") */
  structures?: string[];
  /** kill: kills each side got in this fight (missing = one kill for `side`) */
  kills?: Record<Side, number>;
}

export interface SimResult {
  seed: number;
  winner: Side;
  durationMin: number;
  events: SimEvent[];
  kills: Record<Side, number>;
  /** each champion's game (kills, deaths, assists, objectives and towers, and the `performance` score) */
  players: SimPlayer[];
  /** best performance on the winning team */
  mvp?: ChampId;
  /** best performance on the losing team */
  ace?: ChampId;
}

export interface SimPlayer {
  champ: ChampId;
  side: Side;
  lane: Lane;
  kills: number;
  deaths: number;
  assists: number;
  objectives: number;
  score: number;
}

// ---------- positions.json (minimap simulation; GRID only) ----------

export interface MapPoint {
  x: number;
  y: number;
}

export type StructureType = "tower" | "inhibitor" | "nexus";

export interface MapStructure {
  /** GRID structure id, e.g. "blue-turret-top-1" (1 = outer), "red-inhibitor-mid", "blue-nexus" */
  id: string;
  type: StructureType;
  side: Side;
  /** top / mid / bot, or "base" for the two nexus turrets and the nexus */
  lane: "top" | "mid" | "bot" | "base";
  /** tower tier: 1 outer, 2 inner, 3 inhibitor turret; 0 for others */
  tier: number;
  x: number;
  y: number;
}

/**
 * Where things are on Summoner's Rift, learned from GRID game snapshots. Coordinates are Riot
 * map units; `map` is the frame of the minimap image. Built by the pipeline, read by the app.
 */
export interface PositionsFile {
  version: 1;
  generatedAt: string;
  /** games sampled */
  games: number;
  /** minimap image frame in map units (Riot map 11) */
  map: { min: MapPoint; max: MapPoint };
  structures: MapStructure[];
  /** objective pits: dragon, baron, riftHerald, voidGrubs */
  objectives: Record<string, MapPoint>;
  /** `${side}|${lane}|${minute}` → flat [x0, y0, x1, y1, …] sample positions of that role at that minute */
  roles: Record<string, number[]>;
  /** minute → flat sample positions where champions died */
  deaths: Record<string, number[]>;
  /**
   * Whole games of one player: `${side}|${lane}` → tracks, each a flat [x0, y0, x1, y1, …] by
   * minute (-1, -1 where there's no sample). Following one track keeps movement coherent.
   */
  tracks?: Record<string, number[][]>;
}
