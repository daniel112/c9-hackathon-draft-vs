import type { ChampId, DraftState } from "./types";
import { aiMove, type AiLevel } from "./ai";
import type { StatsIndex } from "./stats";
import type { Rng } from "./rng";

/** The AI never locks in faster than this. */
export const AI_MIN_TURN_MS = 4000;
/** The AI can lock in as late as this long before its clock runs out (pros do too). */
export const AI_LOCK_MARGIN_MS = 1000;
/** The final hover shows at least this long before the lock-in, so you can see what's coming. */
const FINAL_HOVER_MS = 1500;
/** Each hover the AI changes its mind about stays up at least this long. */
const HOVER_HOLD_MS = 2500;

/**
 * How time is spread between the minimum and the clock: t = min + span * u^skew, u uniform.
 * skew < 1 leans long (Easy: you get time to watch), > 1 leans short (Hard: the AI is decisive).
 * Medians on a 30 s clock: Easy ≈ 23 s, Normal ≈ 13 s, Hard ≈ 7 s.
 */
const SKEW: Record<AiLevel, number> = { easy: 0.4, normal: 1.5, hard: 3 };

/** How long the AI takes over one ban or pick, in ms: from 4 s to 1 s before the clock runs out. */
export function aiThinkMs(pace: AiLevel, turnSeconds: number, rng: Rng): number {
  const max = Math.max(AI_MIN_TURN_MS, turnSeconds * 1000 - AI_LOCK_MARGIN_MS);
  return Math.round(AI_MIN_TURN_MS + (max - AI_MIN_TURN_MS) * rng.next() ** SKEW[pace]);
}

export interface AiTurnPlan {
  /** what the AI locks in */
  champ: ChampId;
  /** ms after the turn starts */
  lockAtMs: number;
  /** what the AI hovers and when (ms after the turn starts); the last one is always `champ` */
  hovers: { atMs: number; champ: ChampId }[];
}

/**
 * One AI ban or pick played out like a person: it thinks, hovers something, sometimes changes its
 * mind once or twice (to other plausible champions), then locks in. The choice itself is
 * `aiMove(..., strength)`; `pace` (the difficulty) only sets how long it takes.
 */
export function planAiTurn(
  idx: StatsIndex,
  d: DraftState,
  opts: { strength: AiLevel; pace: AiLevel; turnSeconds: number; rng: Rng },
): AiTurnPlan {
  const { rng } = opts;
  const champ = aiMove(idx, d, opts.strength, rng).champ;
  const lockAtMs = aiThinkMs(opts.pace, opts.turnSeconds, rng);

  // First hover somewhere in the first 15–40% of the turn; the final one well before lock-in.
  const firstAt = Math.max(800, Math.round(lockAtMs * (0.15 + 0.25 * rng.next())));
  const finalAt = Math.max(firstAt, lockAtMs - FINAL_HOVER_MS);
  const room = Math.floor((finalAt - firstAt) / HOVER_HOLD_MS);
  const switches = Math.min(2, rng.int(room + 1));

  // Decoys: popular, role-fitting champions (the easy AI's picks), none of them the real choice.
  const decoys: ChampId[] = [];
  for (let tries = 0; decoys.length < switches && tries < 12; tries++) {
    const c = aiMove(idx, d, "easy", rng).champ;
    if (c !== champ && !decoys.includes(c)) decoys.push(c);
  }
  const seq = [...decoys, champ];
  const gap = seq.length > 1 ? (finalAt - firstAt) / (seq.length - 1) : 0;
  const hovers = seq.map((c, i) => ({ champ: c, atMs: Math.round(i === seq.length - 1 ? finalAt : firstAt + gap * i) }));
  return { champ, lockAtMs, hovers };
}
