import type { ChampId, DraftState, Lane } from "./types";
import { currentStep, openLanes } from "./draft";
import { pickChampion } from "./lanes";
import { scoreDraft, scoreSide } from "./scoring";
import type { StatsIndex } from "./stats";
import type { Rng } from "./rng";

export type AiLevel = "easy" | "normal" | "hard";

/** Picks have no lane in pro draft; apply with pickChampion. */
export interface AiMove {
  champ: ChampId;
}

/** How many of the most-played available champions the AI considers (keeps it fast and "pro-like"). */
const CANDIDATES = 40;
/** Only consider a champion in a lane pros have actually played it in (all patches). */
const MIN_ROLE_GAMES = 10;

/**
 * easy:   random, weighted by how often pros pick/ban the champion
 * normal: greedy on its own team score (champion strength + synergy)
 * hard:   greedy on score gap (also counters the opponent's lanes), and bans your best options
 */
export function aiMove(idx: StatsIndex, d: DraftState, level: AiLevel, rng: Rng): AiMove {
  const step = currentStep(d);
  if (!step) throw new Error("draft is finished");
  const side = step.side;
  const enemy = side === "blue" ? "red" : "blue";
  const pool = idx.pool().filter((c) => !d.taken.includes(c));
  if (pool.length === 0) throw new Error("no champions left");
  // Pro draft: a team's own comfort picks are always candidates, even outside the most-played 40.
  const myTeam = d.teamIds?.[side];
  const enemyTeam = d.teamIds?.[enemy];
  const comfort = (team: string | undefined) => (team ? pool.filter((c) => idx.teamRecord(team, c).games >= 2) : []);
  const top = [...new Set([...pool.slice(0, CANDIDATES), ...comfort(myTeam), ...comfort(enemyTeam)])];
  /** share of a team's games it played this champion in (0 without a team) */
  const teamUse = (team: string | undefined, c: ChampId) => {
    if (!team) return 0;
    const total = idx.teamList.find((t) => t.id === team)?.games ?? 0;
    return total ? idx.teamRecord(team, c).games / total : 0;
  };

  if (step.type === "ban") {
    if (level === "easy")
      return { champ: rng.weighted(top, (c) => idx.banRate(c) + idx.pickRate(c) + teamUse(enemyTeam, c) + 0.01) };
    const enemyOpen = openLanes(d, enemy);
    // Ban what the enemy would most like to pick next (their comfort picks in a pro draft), with a little noise.
    const value = (c: ChampId) => {
      const lane = idx.bestLane(c, enemyOpen);
      const wr = enemyTeam ? idx.teamWinRate(enemyTeam, c, lane) : lane ? idx.winRate(c, lane) : 0.5;
      const strength = lane ? wr - 0.5 : 0;
      return strength * 2 + idx.banRate(c) + idx.pickRate(c) + teamUse(enemyTeam, c) + rng.next() * (level === "hard" ? 0.02 : 0.08);
    };
    return { champ: maxBy(top, value) };
  }

  const open = openLanes(d, side);
  if (level === "easy") {
    // Prefer champions that actually play an open lane.
    const fits = top.filter((c) => open.some((l) => idx.roleGames(c, l) >= MIN_ROLE_GAMES));
    return { champ: rng.weighted(fits.length ? fits : top, (c) => idx.pickRate(c) + teamUse(myTeam, c) + 0.01) };
  }

  let best: AiMove = { champ: top[0]! };
  let bestValue = -Infinity;
  for (const champ of top) {
    if (!open.some((l) => idx.roleGames(champ, l) >= MIN_ROLE_GAMES)) continue;
    const next = pickChampion(idx, d, champ);
    // Skip picks that would leave a champion in a lane pros don't play it in.
    const lane = (Object.entries(next.teams[side].picks) as [Lane, ChampId][]).find(([, c]) => c === champ)?.[0];
    if (!lane || idx.roleGames(champ, lane) < MIN_ROLE_GAMES) continue;
    const v =
      level === "hard"
        ? (() => {
            const r = scoreDraft(idx, next);
            return r[side].total - r[enemy].total;
          })()
        : scoreSide(idx, next, side).total;
    const noisy = v + rng.next() * (level === "hard" ? 0.3 : 10);
    if (noisy > bestValue) {
      bestValue = noisy;
      best = { champ };
    }
  }
  return best;
}

function maxBy<T>(items: readonly T[], f: (t: T) => number): T {
  let best: T = items[0]!;
  let bv = -Infinity;
  for (const i of items) {
    const v = f(i);
    if (v > bv) {
      bv = v;
      best = i;
    }
  }
  return best;
}
