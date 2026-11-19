import Dexie, { liveQuery, type Table } from "dexie";
import { useEffect, useState } from "react";

export interface LeaderboardEntry {
  id?: number;
  nickname: string;
  /** draft score (higher is better) */
  score: number;
  won: boolean;
  mode: string;
  patch: string;
  champions: string[];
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

/** Live-updating top N (updates when any tab on this machine writes). */
export function useLeaderboard(limit = 10, range: Range = "all"): LeaderboardEntry[] {
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);
  useEffect(() => {
    const since = range === "today" ? new Date().setHours(0, 0, 0, 0) : 0;
    const sub = liveQuery(async () => {
      try {
        const top = await db.entries.orderBy("score").reverse().filter((e) => e.createdAt >= since).limit(limit).toArray();
        return top;
      } catch {
        return [];
      }
    }).subscribe({ next: setRows, error: () => setRows([]) });
    return () => sub.unsubscribe();
  }, [limit, range]);
  return rows;
}

/** Admin: export all rows as CSV text (local only; leaderboard rows are not GRID data). */
export async function exportCsv(): Promise<string> {
  const rows = await db.entries.orderBy("createdAt").toArray();
  const head = "nickname,score,won,mode,patch,champions,createdAt";
  const esc = (s: string) => `"${s.replaceAll('"', '""')}"`;
  return [
    head,
    ...rows.map((r) =>
      [esc(r.nickname), r.score, r.won, r.mode, r.patch, esc(r.champions.join(" / ")), new Date(r.createdAt).toISOString()].join(","),
    ),
  ].join("\n");
}

export const clearLeaderboard = () => db.entries.clear();
