/**
 * match-v5 → a slim record with only what the stats need.
 * Champions are stored as Riot numeric championIds (strings); mapping to GRID ids
 * happens at build time, so fixing the mapping never needs a re-crawl.
 */
import { LANES, type Lane } from "@draft-vs/shared";

export const RANKED_SOLO_QUEUE_ID = 420;
/** Games shorter than this are remakes. */
export const MIN_DURATION_S = 300;

/** The subset of match-v5 MatchDto we read. */
export interface RiotMatch {
  metadata: { matchId: string };
  info: {
    queueId: number;
    gameVersion: string;
    gameDuration: number;
    gameStartTimestamp?: number;
    gameCreation: number;
    participants: {
      championId: number;
      championName: string;
      teamId: number;
      teamPosition: string;
      win: boolean;
      gameEndedInEarlySurrender?: boolean;
    }[];
    teams: { teamId: number; win: boolean; bans: { championId: number; pickTurn: number }[] }[];
  };
}

export interface SoloqTeam {
  teamId: "100" | "200";
  /** Riot championIds in lane order: top, jungle, mid, bot, support */
  champs: string[];
}

export interface SoloqMatch {
  id: string;
  patch: string;
  /** epoch ms */
  start: number;
  durationS: number;
  /** tier of the Diamond+ player whose history led us to this game */
  seedTier: string;
  winner: "100" | "200";
  /** [blue (100), red (200)] */
  teams: [SoloqTeam, SoloqTeam];
  /** distinct championIds banned by either team */
  bans: string[];
  /** championId → Riot championName (Data Dragon id, e.g. "MonkeyKing"), for mapping fallback */
  names: Record<string, string>;
}

const POSITION_TO_LANE: Record<string, Lane> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "bot",
  UTILITY: "support",
};

/** "16.17.701.1234" → "16.17", same format as GRID patches. */
export function patchOf(gameVersion: string): string | undefined {
  const m = /^(\d+)\.(\d+)/.exec(gameVersion);
  return m ? `${Number(m[1])}.${Number(m[2])}` : undefined;
}

export type SlimResult = { match: SoloqMatch } | { skip: string };

export function slimMatch(m: RiotMatch, seedTier: string): SlimResult {
  const i = m.info;
  if (i.queueId !== RANKED_SOLO_QUEUE_ID) return { skip: "not ranked solo" };
  const patch = patchOf(i.gameVersion);
  if (!patch) return { skip: "no patch" };
  if (i.gameDuration < MIN_DURATION_S || i.participants.some((p) => p.gameEndedInEarlySurrender))
    return { skip: "remake" };
  if (i.participants.length !== 10) return { skip: "not 10 players" };

  const names: Record<string, string> = {};
  const teams = (["100", "200"] as const).map((teamId): SoloqTeam | undefined => {
    const byLane = new Map<Lane, string>();
    for (const p of i.participants.filter((p) => String(p.teamId) === teamId)) {
      const lane = POSITION_TO_LANE[p.teamPosition];
      if (!lane || byLane.has(lane)) return undefined;
      byLane.set(lane, String(p.championId));
      names[String(p.championId)] = p.championName;
    }
    if (byLane.size !== 5) return undefined;
    return { teamId, champs: LANES.map((l) => byLane.get(l)!) };
  });
  if (!teams[0] || !teams[1]) return { skip: "positions missing" };

  const winTeam = i.teams.find((t) => t.win)?.teamId;
  if (winTeam !== 100 && winTeam !== 200) return { skip: "no winner" };

  const bans = new Set<string>();
  for (const t of i.teams) for (const b of t.bans) if (b.championId > 0) bans.add(String(b.championId));

  return {
    match: {
      id: m.metadata.matchId,
      patch,
      start: i.gameStartTimestamp ?? i.gameCreation,
      durationS: i.gameDuration,
      seedTier,
      winner: String(winTeam) as "100" | "200",
      teams: [teams[0], teams[1]],
      bans: [...bans],
      names,
    },
  };
}
