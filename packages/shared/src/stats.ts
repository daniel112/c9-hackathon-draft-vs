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

/**
 * How much one solo queue game counts against one pro game (owner's call, 2026-12-15): in lane matchups, in the
 * champion win rate's fallback, and in the roles of champions pros barely play (`withSoloq`).
 */
export const SOLOQ_WEIGHT = 0.5;

/** Below this many pro games (all patches), a champion's roles also count its solo queue games. */
export const ROLE_FALLBACK_GAMES = 10;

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
  /** Lane games per champion plus solo queue ones at `SOLOQ_WEIGHT`, for counters only (`withSoloq`). */
  private counterLanes?: Map<string, Agg>;
  /** Solo queue lane games per champion at `SOLOQ_WEIGHT`, all its patches (`withSoloq`). */
  private soloqLanes = new Map<string, Agg>();
  private soloqWr = new Map<ChampId, number>();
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
    // Three levels: the patch window, pulled toward the champion's all-patch pro rate, pulled toward its solo
    // queue rate (`withSoloq`; itself pulled toward 50%), so solo queue only shows where pro games are few.
    const base = lane ? this.soloqLaneWr(champ, lane) : (this.soloqWr.get(champ) ?? 0.5);
    const prior = (allW + base * this.opts.priorK) / (allG + this.opts.priorK);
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
   * Blend in solo queue games, each counting as `weight` of a pro game, all its patches alike:
   * - lane matchups (`laneMatchup`: draft score, AI, hover line, counters) and the counters' "plays this lane"
   *   check (`counterRoleGames`);
   * - the champion win rate's last fallback (`winRate`): the solo queue rate replaces 50% under the pro numbers;
   * - the roles of champions with under `ROLE_FALLBACK_GAMES` pro games (`roleGames`);
   * - the pool: every champion with solo queue games can be drafted (`pool`), named from the solo queue file.
   * Call once, right after building the index.
   */
  withSoloq(soloq: StatsFile | undefined, weight = SOLOQ_WEIGHT): this {
    if (!soloq || this.counterLanes) return this;
    // A champion the solo queue file couldn't match to a pro id (`riot-{key}`) but the pro file has by name is
    // the same champion: count it under the pro id, so it isn't listed twice.
    const byName = new Map([...this.names].map(([id, n]) => [n.toLowerCase(), id]));
    const ids = new Map<ChampId, ChampId>();
    for (const c of soloq.champions) {
      const pro = byName.get(c.name.toLowerCase());
      if (pro && pro !== c.id && !this.names.has(c.id)) ids.set(c.id, pro);
    }
    const id = (c: ChampId) => ids.get(c) ?? c;
    for (const r of soloq.laneMatchups) {
      const [a, b] = [id(r.a), id(r.b)];
      const [x, xWins] = a < b ? [`${a}|${b}`, r.aWins] : [`${b}|${a}`, r.games - r.aWins];
      add(this.matchups, `${r.lane}|${x}`, r.games * weight, xWins * weight);
    }
    for (const r of soloq.champLane) add(this.soloqLanes, `${id(r.champ)}|${r.lane}`, r.games * weight, r.wins * weight);
    const l = new Map<string, Agg>();
    for (const [k, v] of this.champLaneAll) l.set(k, { ...v });
    for (const [k, v] of this.soloqLanes) add(l, k, v.games, v.wins);
    this.counterLanes = l;
    for (const c of soloq.champions) {
      if (ids.has(c.id)) continue;
      if (!this.names.has(c.id)) this.names.set(c.id, c.name);
      const t = LANES.reduce((a, ln) => {
        const v = this.soloqLanes.get(`${c.id}|${ln}`);
        return v ? { games: a.games + v.games, wins: a.wins + v.wins } : a;
      }, { games: 0, wins: 0 });
      if (t.games) this.soloqWr.set(c.id, smooth(t.wins, t.games, this.opts.priorK));
    }
    return this;
  }

  /** Solo queue win rate in a lane, pulled toward 50% (50% without `withSoloq`). */
  private soloqLaneWr(champ: ChampId, lane: Lane): number {
    const v = this.soloqLanes.get(`${champ}|${lane}`);
    return v ? smooth(v.wins, v.games, this.opts.priorK) : 0.5;
  }

  /** Weighted solo queue games (`withSoloq`), optionally in one lane. */
  soloqGames(champ: ChampId, lane?: Lane): number {
    const lanes: readonly Lane[] = lane ? [lane] : LANES;
    return lanes.reduce((s, l) => s + (this.soloqLanes.get(`${champ}|${l}`)?.games ?? 0), 0);
  }

  /** Pro games across all patches, any lane. */
  proGames(champ: ChampId): number {
    return LANES.reduce((s, l) => s + (this.champLaneAll.get(`${champ}|${l}`)?.games ?? 0), 0);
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

  /**
   * Games this champion has in a lane across all patches (role familiarity). Pro games; for a champion with under
   * `ROLE_FALLBACK_GAMES` of them, plus its weighted solo queue games (`withSoloq`), so it still has real roles.
   */
  roleGames(champ: ChampId, lane: Lane): number {
    const pro = this.champLaneAll.get(`${champ}|${lane}`)?.games ?? 0;
    return this.proGames(champ) < ROLE_FALLBACK_GAMES ? pro + this.soloqGames(champ, lane) : pro;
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

  /**
   * Champions that can be drafted, most played first: those with pro picks or bans in the window, then (with
   * `withSoloq`) every other champion with solo queue games, by those.
   */
  pool(): ChampId[] {
    const inWindow = (c: ChampId) => this.games(c) > 0 || (this.draft.get(c)?.bans ?? 0) > 0;
    return [...this.names.keys()]
      .filter((c) => inWindow(c) || this.soloqGames(c) > 0)
      .sort((x, y) => this.games(y) - this.games(x) || this.soloqGames(y) - this.soloqGames(x));
  }

  /** Whether the champion has no pro picks in the patch window (its numbers lean on older or solo queue games). */
  fewProGames(champ: ChampId): boolean {
    return this.games(champ) < 1;
  }
}

/** The season a patch belongs to: its major version ("16.17" → "16"). */
export const seasonOf = (patch: string) => patch.split(".")[0] ?? patch;

/** Riot numbers patches by year since 2025 (15.x = 2025, 16.x = 2026). */
export const seasonYear = (season: string) => 2010 + Number(season);

export interface Season {
  /** major version, e.g. "16" */
  season: string;
  /** what a draft and a leaderboard row record as their patch, e.g. "16.x" */
  id: string;
  /** player-facing name, e.g. "2026 season" */
  label: string;
  /** the season's patches, oldest → newest */
  patches: string[];
  games: number;
}

/** The newest season in a stats file. Every draft is scored on it (owner's call, 2026-12-17: no random patch). */
export function latestSeason(stats: StatsFile): Season {
  const last = stats.patches.at(-1);
  if (!last) throw new Error("stats file has no patches");
  const season = seasonOf(last);
  const patches = stats.patches.filter((p) => seasonOf(p) === season);
  const year = seasonYear(season);
  return {
    season,
    id: `${season}.x`,
    label: Number.isFinite(year) ? `${year} season` : `Season ${season}`,
    patches,
    games: patches.reduce((n, p) => n + (stats.gamesByPatch[p] ?? 0), 0),
  };
}

/** "2026 season" for a season id ("16.x"); "Patch 15.8" for a single patch (leaderboard rows from the random-patch days). */
export const patchLabel = (patch: string) => {
  if (!patch.endsWith(".x")) return `Patch ${patch}`;
  const year = seasonYear(seasonOf(patch));
  return Number.isFinite(year) ? `${year} season` : `Season ${seasonOf(patch)}`;
};

/**
 * The index every draft uses: the whole latest season, each of its patches counting fully. Earlier seasons
 * still feed the all-patch baseline, team records and roles, and matchups and synergy at `pairOutsideWindowWeight`.
 */
export function seasonIndex(stats: StatsFile, opts: StatsOptions = DEFAULT_STATS_OPTIONS): StatsIndex {
  const { patches } = latestSeason(stats);
  return new StatsIndex(stats, patches.at(-1)!, { ...opts, patchWindow: patches.length - 1, patchDecay: 1 });
}
