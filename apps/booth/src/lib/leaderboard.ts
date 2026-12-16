import Dexie, { liveQuery, type Table } from "dexie";
import { useEffect, useState } from "react";
import type { DataSource } from "./stats";

export interface LeaderboardEntry {
  id?: number;
  nickname: string;
  /** draft score (higher is better) */
  score: number;
  won: boolean;
  mode: string;
  /** which data the draft used; missing on rows saved before solo queue existed (= "pro") */
  source?: DataSource;
  patch: string;
  champions: string[];
  /** Pro draft: "Cloud9 Kia vs T1" */
  matchup?: string;
  /** Pro draft: [your team id, opponent team id], for logos */
  teamIds?: [string, string];
  /** this player's best performer in the simulated game: MVP if they won, ACE if they lost (index into `champions`);
   * missing on rows saved before MVP/ACE existed */
  award?: { champion: number; kind: "MVP" | "ACE" };
  createdAt: number;
}

class BoothDb extends Dexie {
  entries!: Table<LeaderboardEntry, number>;
  constructor() {
    super("draft-vs");
    this.version(1).stores({ entries: "++id, score, createdAt, nickname" });
  }
}

const db = new BoothDb();

/** Never throws: the game must keep working if IndexedDB is unavailable. */
export async function saveEntry(e: Omit<LeaderboardEntry, "id" | "createdAt">): Promise<void> {
  try {
    await db.entries.add({ ...e, createdAt: Date.now() });
  } catch (err) {
    console.warn("leaderboard save failed", err);
  }
}

export type Range = "today" | "all";

export const entrySource = (e: LeaderboardEntry): DataSource => e.source ?? "pro";

/**
 * Live-updating top N (updates when any tab on this machine writes).
 * Pro and solo queue scores come from different data, so each has its own board.
 */
export function useLeaderboard(limit = 10, range: Range = "all", source: DataSource = "pro"): LeaderboardEntry[] {
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);
  useEffect(() => {
    const since = range === "today" ? new Date().setHours(0, 0, 0, 0) : 0;
    const sub = liveQuery(async () => {
      try {
        const top = await db.entries.orderBy("score").reverse().filter((e) => e.createdAt >= since && entrySource(e) === source).limit(limit).toArray();
        return top;
      } catch {
        return [];
      }
    }).subscribe({ next: setRows, error: () => setRows([]) });
    return () => sub.unsubscribe();
  }, [limit, range, source]);
  return rows;
}

/** Admin: export all rows as CSV text (local only; leaderboard rows are not GRID data). */
export async function exportCsv(): Promise<string> {
  const rows = await db.entries.orderBy("createdAt").toArray();
  const head = "nickname,score,won,mode,source,patch,champions,award,createdAt";
  const esc = (s: string) => `"${s.replaceAll('"', '""')}"`;
  return [
    head,
    ...rows.map((r) =>
      [esc(r.nickname), r.score, r.won, r.mode, entrySource(r), r.patch, esc(r.champions.join(" / ")), r.award ? esc(`${r.award.kind} ${r.champions[r.award.champion] ?? ""}`) : "", new Date(r.createdAt).toISOString()].join(","),
    ),
  ].join("\n");
}

export const clearLeaderboard = () => db.entries.clear();

/**
 * Player-facing help level for a stored `mode`. The ids stay "easy" / "normal" / "hard" (saved in leaderboard
 * rows) but the levels are named Normal, Hard and Pro. Two-player rows are stored as "local" and read "Friend".
 */
export const HELP_LEVEL_LABEL = { easy: "Normal", normal: "Hard", hard: "Pro", local: "Friend" } as const;
export const helpLevelLabel = (mode: string): string => (HELP_LEVEL_LABEL as Record<string, string>)[mode] ?? mode;
