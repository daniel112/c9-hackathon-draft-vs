/**
 * Source-independent counting: turns finished games (champions already in lane order)
 * into the count tables of StatsFile. Used by both the GRID and the solo queue builders.
 */
import {
  LANES,
  type ChampLaneRow,
  type Lane,
  type LaneMatchupRow,
  type Side,
  type StatsFile,
  type SynergyRow,
} from "@draft-vs/shared";

/** "15.9" < "15.10" < "16.1" */
export const comparePatch = (a: string, b: string) => {
  const [a1 = 0, a2 = 0] = a.split(".").map(Number);
  const [b1 = 0, b2 = 0] = b.split(".").map(Number);
  return a1 - b1 || a2 - b2;
};

/** Accumulate counts keyed by a string, keeping the row shape. */
export class Counter<T extends object> {
  readonly rows = new Map<string, T>();
  bump(key: string, init: () => T, update: (row: T) => void) {
    let r = this.rows.get(key);
    if (!r) this.rows.set(key, (r = init()));
    update(r);
  }
}

/** One finished game. Each team's `champs` are in lane order: top, jungle, mid, bot, support. */
export interface CountGame {
  patch: string;
  /** teamId of the winning team */
  winner: string;
  teams: { teamId: string; side: Side; champs: string[] }[];
}

export function countGames(games: CountGame[]) {
  const champLane = new Counter<ChampLaneRow>();
  const matchups = new Counter<LaneMatchupRow>();
  const synergy = new Counter<SynergyRow>();
  const gamesByPatch: Record<string, number> = {};
  const sides: StatsFile["sides"] = { blue: { games: 0, wins: 0 }, red: { games: 0, wins: 0 } };

  for (const g of games) {
    gamesByPatch[g.patch] = (gamesByPatch[g.patch] ?? 0) + 1;
    for (const t of g.teams) {
      const won = t.teamId === g.winner ? 1 : 0;
      sides[t.side].games++;
      sides[t.side].wins += won;
      t.champs.forEach((champ, i) => {
        const lane = LANES[i]!;
        champLane.bump(`${champ}|${g.patch}|${lane}`, () => ({ champ, patch: g.patch, lane, games: 0, wins: 0 }), (r) => {
          r.games++;
          r.wins += won;
        });
      });
      for (let i = 0; i < 5; i++)
        for (let j = i + 1; j < 5; j++) {
          const [a, b] = [t.champs[i]!, t.champs[j]!].sort();
          synergy.bump(`${a}|${b}|${g.patch}`, () => ({ a: a!, b: b!, patch: g.patch, games: 0, wins: 0 }), (r) => {
            r.games++;
            r.wins += won;
          });
        }
    }
    const [t1, t2] = g.teams as [CountGame["teams"][0], CountGame["teams"][0]];
    for (let i = 0; i < 5; i++) {
      const lane: Lane = LANES[i]!;
      const c1 = t1.champs[i]!;
      const c2 = t2.champs[i]!;
      const [a, b] = c1 < c2 ? [c1, c2] : [c2, c1];
      const aTeam = a === c1 ? t1.teamId : t2.teamId;
      matchups.bump(`${lane}|${a}|${b}|${g.patch}`, () => ({ lane, a, b, patch: g.patch, games: 0, aWins: 0 }), (r) => {
        r.games++;
        r.aWins += g.winner === aTeam ? 1 : 0;
      });
    }
  }
  return {
    gamesByPatch,
    sides,
    champLane: [...champLane.rows.values()],
    laneMatchups: [...matchups.rows.values()],
    synergy: [...synergy.rows.values()],
  };
}
