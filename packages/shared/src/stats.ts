import type { ChampId, Lane, StatsFile } from "./types";
import { LANES } from "./types";

export interface StatsOptions {
  /** Pseudo-games pulling a champion's patch-window win rate toward its all-patch win rate. */
  smoothingK: number;
  /** Pseudo-games pulling the all-patch win rate (the prior) toward 50%. */
  priorK: number;
  /** Stronger smoothing for pair stats (matchups, synergy), which have fewer games. */
  pairSmoothingK: number;
  /** How many earlier patches to blend in. */
  patchWindow: number;
  /** Weight multiplier per patch further back (1 = target patch). */
  patchDecay: number;
  /** Matchup/synergy pairs are sparse, so patches outside the window still count at this weight. */
  pairOutsideWindowWeight: number;
}

export const DEFAULT_STATS_OPTIONS: StatsOptions = {
  smoothingK: 40,
  priorK: 100,
  pairSmoothingK: 30,
  patchWindow: 4,
  patchDecay: 0.6,
  pairOutsideWindowWeight: 0.3,
};

interface Agg {
  games: number;
  wins: number;
}

export const smooth = (wins: number, games: number, k: number) => (wins + 0.5 * k) / (games + k);

const add = (m: Map<string, Agg>, key: string, games: number, wins: number) => {
  const cur = m.get(key);
  if (cur) {
    cur.games += games;
    cur.wins += wins;
  } else m.set(key, { games, wins });
};

const pairKey = (a: ChampId, b: ChampId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Patch-weighted, smoothed lookups over stats.json. Build one per patch (cheap: ~15k rows).
 * All weighting/smoothing happens here so stats.json can stay raw counts.
 */
export class StatsIndex {
  readonly names = new Map<ChampId, string>();
  readonly weights = new Map<string, number>();
  private champLane = new Map<string, Agg>(); // `${champ}|${lane}`, weighted to this patch
  private champLaneAll = new Map<string, Agg>(); // all patches, for "is this their role"
  private matchups = new Map<string, Agg>(); // `${lane}|${a}|${b}` with a<b, wins for a
  private synergy = new Map<string, Agg>();
  private draft = new Map<ChampId, { bans: number; firstPicks: number }>();
  private windowGames = 0;
  readonly sideWr: number;

  constructor(
    readonly stats: StatsFile,
    readonly patch: string,
    readonly opts: StatsOptions = DEFAULT_STATS_OPTIONS,
  ) {
    for (const c of stats.champions) this.names.set(c.id, c.name);

    const idx = stats.patches.indexOf(patch);
    if (idx < 0) throw new Error(`unknown patch ${patch}`);
    for (let i = 0; i <= opts.patchWindow && idx - i >= 0; i++) {
      this.weights.set(stats.patches[idx - i]!, opts.patchDecay ** i);
    }
    const w = (p: string) => this.weights.get(p) ?? 0;
    const pw2 = (p: string) => this.weights.get(p) ?? (stats.patches.indexOf(p) < idx ? opts.pairOutsideWindowWeight : 0);

    for (const [p, n] of Object.entries(stats.gamesByPatch)) this.windowGames += n * w(p);
    for (const r of stats.champLane) {
      add(this.champLaneAll, `${r.champ}|${r.lane}`, r.games, r.wins);
      const pw = w(r.patch);
      if (pw) add(this.champLane, `${r.champ}|${r.lane}`, r.games * pw, r.wins * pw);
    }
    for (const r of stats.laneMatchups) {
      const pw = pw2(r.patch);
      if (pw) add(this.matchups, `${r.lane}|${r.a}|${r.b}`, r.games * pw, r.aWins * pw);
    }
    for (const r of stats.synergy) {
      const pw = pw2(r.patch);
      if (pw) add(this.synergy, pairKey(r.a, r.b), r.games * pw, r.wins * pw);
    }
    for (const r of stats.draft) {
      const pw = w(r.patch);
      if (!pw) continue;
      const cur = this.draft.get(r.champ) ?? { bans: 0, firstPicks: 0 };
      cur.bans += r.bans * pw;
      cur.firstPicks += r.firstPicks * pw;
      this.draft.set(r.champ, cur);
    }
    const s = stats.sides.blue;
    this.sideWr = s.games ? s.wins / s.games : 0.5;
  }

  name = (c: ChampId) => this.names.get(c) ?? c;

  /** Weighted games in the patch window, optionally for one lane. */
  games(champ: ChampId, lane?: Lane): number {
    const lanes: readonly Lane[] = lane ? [lane] : LANES;
    return lanes.reduce((s, l) => s + (this.champLane.get(`${champ}|${l}`)?.games ?? 0), 0);
  }

  /**
   * Smoothed win rate in the patch window (all lanes if lane omitted).
   * Two-level shrinkage: the patch window is pulled toward the champion's all-patch rate
   * in that lane, which is itself pulled toward 50%. Small recent samples can't spike.
   */
  winRate(champ: ChampId, lane?: Lane): number {
    const lanes: readonly Lane[] = lane ? [lane] : LANES;
    let g = 0;
    let wn = 0;
    let allG = 0;
    let allW = 0;
    for (const l of lanes) {
      const a = this.champLane.get(`${champ}|${l}`);
      if (a) {
        g += a.games;
        wn += a.wins;
      }
      const all = this.champLaneAll.get(`${champ}|${l}`);
      if (all) {
        allG += all.games;
        allW += all.wins;
      }
    }
    const prior = smooth(allW, allG, this.opts.priorK);
    const k = this.opts.smoothingK;
    return (wn + prior * k) / (g + k);
  }

  /** Share of games in the window where this champion was picked (any lane). */
  pickRate(champ: ChampId): number {
    return this.windowGames ? this.games(champ) / this.windowGames : 0;
  }

  banRate(champ: ChampId): number {
    return this.windowGames ? (this.draft.get(champ)?.bans ?? 0) / this.windowGames : 0;
  }

  /** Smoothed win rate of `mine` against `theirs` in the same lane. */
  laneMatchup(lane: Lane, mine: ChampId, theirs: ChampId): { wr: number; games: number } {
    const [a, b] = mine < theirs ? [mine, theirs] : [theirs, mine];
    const agg = this.matchups.get(`${lane}|${a}|${b}`);
    if (!agg) return { wr: 0.5, games: 0 };
    const aWr = smooth(agg.wins, agg.games, this.opts.pairSmoothingK);
    return { wr: mine === a ? aWr : 1 - aWr, games: agg.games };
  }

  synergyOf(a: ChampId, b: ChampId): { wr: number; games: number } {
    const agg = this.synergy.get(pairKey(a, b));
    if (!agg) return { wr: 0.5, games: 0 };
    return { wr: smooth(agg.wins, agg.games, this.opts.pairSmoothingK), games: agg.games };
  }

  /** Games this champion has in a lane across all patches (role familiarity). */
  roleGames(champ: ChampId, lane: Lane): number {
    return this.champLaneAll.get(`${champ}|${lane}`)?.games ?? 0;
  }

  /** The open lane this champion is most played in (all patches). */
  bestLane(champ: ChampId, open: readonly Lane[]): Lane | undefined {
    let best: Lane | undefined;
    let bestGames = -1;
    for (const l of open) {
      const g = this.roleGames(champ, l);
      if (g > bestGames) {
        best = l;
        bestGames = g;
      }
    }
    return best;
  }

  /** Champions with pro games in the window, most played first. */
  pool(): ChampId[] {
    return this.stats.champions
      .map((c) => c.id)
      .filter((c) => this.games(c) > 0 || (this.draft.get(c)?.bans ?? 0) > 0)
      .sort((x, y) => this.games(y) - this.games(x));
  }
}
