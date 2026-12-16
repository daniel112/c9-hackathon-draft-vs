import type { ChampId, GameTempo, Lane, Side, StatsFile, TeamChampRow, TeamInfo } from "./types";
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
  /** Pseudo-games pulling a team's record with/against a champion toward the general rate. */
  teamSmoothingK: number;
}

export const DEFAULT_STATS_OPTIONS: StatsOptions = {
  smoothingK: 40,
  priorK: 100,
  pairSmoothingK: 30,
  patchWindow: 4,
  patchDecay: 0.6,
  pairOutsideWindowWeight: 0.3,
  teamSmoothingK: 20,
};

interface Agg {
  games: number;
  wins: number;
}

/** How much one solo queue game counts in lane matchups, against one pro game (owner's call, 2026-12-15). */
export const SOLOQ_LANE_WEIGHT = 0.5;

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
  /** Lane games per champion plus solo queue ones at `SOLOQ_LANE_WEIGHT`, for counters only (`withSoloqLanes`). */
  private counterLanes?: Map<string, Agg>;
  private draft = new Map<ChampId, { bans: number; firstPicks: number }>();
  private windowGames = 0;
  private teamChamps = new Map<string, TeamChampRow>(); // `${team}|${champ}`
  readonly teamList: TeamInfo[];
  /** Real kill timing for the simulated game (GRID stats built with the feed pass; else undefined). */
  readonly tempo?: GameTempo;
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
    for (const r of stats.teamChamps ?? []) this.teamChamps.set(`${r.team}|${r.champ}`, r);
    this.teamList = stats.teams ?? [];
    this.tempo = stats.tempo;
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

  /**
   * Blend solo queue games into lane matchups (`laneMatchup`: draft score, AI, hover line, counters) and into the
   * counters' "plays this lane" check (`counterRoleGames`). Each solo queue game counts as `weight` of a pro game,
   * all its patches alike. Call once, right after building the index.
   */
  withSoloqLanes(soloq: StatsFile | undefined, weight = SOLOQ_LANE_WEIGHT): this {
    if (!soloq || this.counterLanes) return this;
    for (const r of soloq.laneMatchups) add(this.matchups, `${r.lane}|${r.a}|${r.b}`, r.games * weight, r.aWins * weight);
    const l = new Map<string, Agg>();
    for (const [k, v] of this.champLaneAll) l.set(k, { ...v });
    for (const r of soloq.champLane) add(l, `${r.champ}|${r.lane}`, r.games * weight, r.wins * weight);
    this.counterLanes = l;
    return this;
  }

  /** `roleGames` for counter picks, with solo queue games when `withSoloqLanes` was given them. */
  counterRoleGames(champ: ChampId, lane: Lane): number {
    return (this.counterLanes ?? this.champLaneAll).get(`${champ}|${lane}`)?.games ?? 0;
  }

  synergyOf(a: ChampId, b: ChampId): { wr: number; games: number } {
    const agg = this.synergy.get(pairKey(a, b));
    if (!agg) return { wr: 0.5, games: 0 };
    return { wr: smooth(agg.wins, agg.games, this.opts.pairSmoothingK), games: agg.games };
  }

  teamName = (team: string) => this.teamList.find((t) => t.id === team)?.name ?? team;

  /** A team's raw record with and against a champion (all patches). */
  teamRecord(team: string, champ: ChampId): { games: number; wins: number; vsGames: number; vsWins: number } {
    return this.teamChamps.get(`${team}|${champ}`) ?? { games: 0, wins: 0, vsGames: 0, vsWins: 0 };
  }

  /**
   * Win rate of this champion for this team: the team's own record pulled toward the general win rate.
   * Comfort picks a team wins with score higher; champions it has never played score the general rate.
   */
  teamWinRate(team: string, champ: ChampId, lane?: Lane): number {
    const r = this.teamRecord(team, champ);
    const k = this.opts.teamSmoothingK;
    return (r.wins + this.winRate(champ, lane) * k) / (r.games + k);
  }

  /**
   * How much better than usual a side does, as a win-rate edge (blue +0.03 means 3 points above 50%).
   * Without a team: the general blue-side rate (red gets the opposite). With a team: the team's win rate on
   * that side minus its overall win rate, pulled toward the general edge (teamSmoothingK games' worth), so a
   * team with few games on a side keeps close to the general number. Team strength itself is not in it.
   */
  sideEdge(side: Side, team?: string): { edge: number; general: number; record?: { games: number; wins: number; overall: number } } {
    const general = (side === "blue" ? 1 : -1) * (this.sideWr - 0.5);
    const t = team ? this.teamList.find((x) => x.id === team) : undefined;
    const r = t?.sides?.[side];
    if (!t || !r || !t.games) return { edge: general, general };
    const k = this.opts.teamSmoothingK;
    const overall = t.wins / t.games;
    const raw = r.games ? r.wins / r.games - overall : 0;
    return { edge: (raw * r.games + general * k) / (r.games + k), general, record: { ...r, overall } };
  }

  /** How this team does when the opponent plays this champion, pulled toward 50%. */
  teamVsRate(team: string, champ: ChampId): number {
    const r = this.teamRecord(team, champ);
    return smooth(r.vsWins, r.vsGames, this.opts.teamSmoothingK);
  }

  /** Games this champion has in a lane across all patches (role familiarity). */
  roleGames(champ: ChampId, lane: Lane): number {
    return this.champLaneAll.get(`${champ}|${lane}`)?.games ?? 0;
  }

  /**
   * The lane this champion is most played in, across all patches, with its share of the champion's games.
   * It's what players expect the champion to play, not where it will end up. Undefined with no games.
   */
  mainRole(champ: ChampId): { lane: Lane; share: number } | undefined {
    let lane: Lane | undefined;
    let most = 0;
    let total = 0;
    for (const l of LANES) {
      const g = this.roleGames(champ, l);
      total += g;
      if (g > most) {
        most = g;
        lane = l;
      }
    }
    return lane ? { lane, share: most / total } : undefined;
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
