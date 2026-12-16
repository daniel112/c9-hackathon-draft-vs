import { LANES, type Lane } from "@draft-vs/shared";

/**
 * meta/rosters.csv row order is only lane order (top, jungle, mid, bot, support) in early-2025
 * events; later events use another order. So lanes are inferred:
 *
 * 1. Seed P(lane | champion) and P(lane | player) from roster slot order (right often enough to start).
 * 2. For each team-game, pick the lane permutation (5! = 120) that maximises
 *    Σ log P(lane | champ) + log P(lane | player).
 * 3. Re-estimate both priors from those assignments and repeat.
 *
 * Players almost always play one role, so the player prior quickly locks in the right answer.
 */
export interface TeamSlot {
  champ: string;
  player: string;
}

const PERMS: number[][] = permutations([0, 1, 2, 3, 4]);
const ITERATIONS = 6;
const ALPHA = 1; // Laplace smoothing

export function assignLanes(teams: TeamSlot[][]): Lane[][] {
  // initial assignment = slot order
  let assign: number[][] = teams.map(() => [0, 1, 2, 3, 4]);
  for (let it = 0; it < ITERATIONS; it++) {
    const champCounts = new Map<string, number[]>();
    const playerCounts = new Map<string, number[]>();
    const bump = (m: Map<string, number[]>, k: string, lane: number) => {
      const arr = m.get(k) ?? [0, 0, 0, 0, 0];
      arr[lane]!++;
      m.set(k, arr);
    };
    teams.forEach((t, ti) =>
      t.forEach((slot, si) => {
        const lane = assign[ti]![si]!;
        bump(champCounts, slot.champ, lane);
        bump(playerCounts, slot.player, lane);
      }),
    );
    const logp = (m: Map<string, number[]>, k: string, lane: number) => {
      const arr = m.get(k) ?? [0, 0, 0, 0, 0];
      const total = arr.reduce((a, b) => a + b, 0);
      return Math.log((arr[lane]! + ALPHA) / (total + 5 * ALPHA));
    };
    let changed = 0;
    assign = teams.map((t, ti) => {
      let best = assign[ti]!;
      let bestScore = -Infinity;
      for (const perm of PERMS) {
        let s = 0;
        for (let si = 0; si < 5; si++) s += logp(champCounts, t[si]!.champ, perm[si]!) + logp(playerCounts, t[si]!.player, perm[si]!);
        if (s > bestScore) {
          bestScore = s;
          best = perm;
        }
      }
      if (best.join() !== assign[ti]!.join()) changed++;
      return best;
    });
    console.log(`  lane inference pass ${it + 1}: ${changed} team-games reassigned`);
    if (changed === 0) break;
  }
  return assign.map((a) => a.map((i) => LANES[i]!));
}

function permutations(xs: number[]): number[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}
