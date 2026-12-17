/**
 * Draft hints for human players.
 *
 * Ban recommendations: for every champion still available, imagine the enemy picks it next
 * (lanes re-fitted as usual) and measure how much the score gap moves in the enemy's favour.
 * Because scoring includes the enemy's pro team (comfort picks, team history), this naturally
 * recommends banning what *that team* is good at, not just what's strong in general.
 */
import { LANES, type ChampId, type DraftState, type Lane, type Side } from "./types";
import { autoLanes } from "./lanes";
import { openLanes } from "./draft";
import { openRoleShare } from "./ai";
import { scoreSide } from "./scoring";
import type { StatsIndex } from "./stats";

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");

/** The draft if `side` added `champ` to its picks now (no step change; for "what if" scoring). */
function withPick(idx: StatsIndex, d: DraftState, side: Side, champ: ChampId): DraftState {
  const team = d.teams[side];
  const order = [...team.order, champ];
  return { ...d, teams: { ...d.teams, [side]: { ...team, order, picks: autoLanes(idx, order) } } };
}

const gap = (idx: StatsIndex, d: DraftState, side: Side) => scoreSide(idx, d, side).total - scoreSide(idx, d, other(side)).total;

export interface BanSuggestion {
  champ: ChampId;
  /** how many points the enemy would gain on the score gap by picking it */
  threat: number;
}

/** Pro presence (pick rate + ban rate on these patches) at which a champion the enemy has never played counts fully. */
export const BAN_PRESENCE_FULL = 0.2;

/**
 * How likely `side` is to pick this champion, 0–1 (owner's call, 2026-12-17). A pro team's own champions count
 * fully, more so the more games it has on them (0.6 after one game, 1 from five); anything else counts by its pro
 * presence on these patches, fully from `BAN_PRESENCE_FULL`. So a champion the team never plays and pros rarely
 * touch isn't worth a ban, however good the score says it would be.
 */
export function pickLikelihood(idx: StatsIndex, d: DraftState, side: Side, champ: ChampId): number {
  const meta = Math.min(1, (idx.pickRate(champ) + idx.banRate(champ)) / BAN_PRESENCE_FULL);
  const team = d.teamIds?.[side];
  const games = team ? idx.teamRecord(team, champ).games : 0;
  return Math.max(meta, games ? Math.min(1, 0.5 + games / 10) : 0);
}

/**
 * Best bans for `side` right now: the champions that would help the enemy most if they picked
 * them next. Considers champions with recent games (the pool) that are still available.
 */
export function recommendBans(idx: StatsIndex, d: DraftState, side: Side, count = 3): BanSuggestion[] {
  const enemy = other(side);
  if (d.teams[enemy].order.length >= 5) return [];
  const base = gap(idx, d, enemy);
  const taken = new Set(d.taken);
  return idx
    .pool()
    .filter((c) => !taken.has(c))
    // Weighted by how likely the enemy is to still want it: roles they've filled don't count, and neither do
    // champions they'd hardly pick (`pickLikelihood`).
    .map((champ) => ({
      champ,
      threat:
        (gap(idx, withPick(idx, d, enemy, champ), enemy) - base) *
        openRoleShare(idx, champ, openLanes(d, enemy)) *
        pickLikelihood(idx, d, enemy, champ),
    }))
    .filter((s) => s.threat > 0)
    .sort((a, b) => b.threat - a.threat)
    .slice(0, count);
}

export interface PickSuggestion {
  champ: ChampId;
  /** how many points `side` would gain on the score gap by picking it now (lanes re-fitted) */
  gain: number;
}

/**
 * Strongest picks for `side` right now: the available champions that would raise its score lead the
 * most if it picked them next. Deterministic (no noise), so the suggestion doesn't flicker.
 */
/** A lane a champion really plays: at least this share of its pro games, and `FLEX_MIN_GAMES` games, are there. */
export const FLEX_SHARE = 0.05;
export const FLEX_MIN_GAMES = 5;

/** The lanes a champion really plays (all of them when it has no pro games, so it's never ruled out). */
export function lanesPlayed(idx: StatsIndex, champ: ChampId): Lane[] {
  const games = LANES.map((l) => idx.roleGames(champ, l));
  const total = games.reduce((a, b) => a + b, 0);
  if (!total) return [...LANES];
  return LANES.filter((_, i) => games[i]! >= FLEX_MIN_GAMES && games[i]! / total >= FLEX_SHARE);
}

/**
 * Whether these champions can all play different lanes they really play (`lanesPlayed`), keeping `reserved` free.
 * Flex picks count both ways: a team with Maokai (jungle or support) still has jungle open if Maokai goes support.
 */
export function canFitLanes(idx: StatsIndex, champs: readonly ChampId[], reserved?: Lane): boolean {
  const options = champs.map((c) => lanesPlayed(idx, c).filter((l) => l !== reserved));
  const used = new Set<Lane>();
  const place = (i: number): boolean => {
    if (i === options.length) return true;
    for (const l of options[i]!) {
      if (used.has(l)) continue;
      used.add(l);
      if (place(i + 1)) return true;
      used.delete(l);
    }
    return false;
  };
  return place(0);
}

/** Whether `champ` still fits `side`'s team: every pick, and it, can take a lane they really play (flex aware). */
const fitsTeam = (idx: StatsIndex, d: DraftState, side: Side, champ: ChampId) => canFitLanes(idx, [...d.teams[side].order, champ]);

export function strongestPicks(idx: StatsIndex, d: DraftState, side: Side, count = 1): PickSuggestion[] {
  if (d.teams[side].order.length >= 5) return [];
  const base = gap(idx, d, side);
  const taken = new Set(d.taken);
  return idx
    .pool()
    .filter((c) => !taken.has(c) && fitsTeam(idx, d, side, c))
    .map((champ) => ({ champ, gain: gap(idx, withPick(idx, d, side, champ), side) - base }))
    .sort((a, b) => b.gain - a.gain)
    .slice(0, count);
}

// ---------- scouting panels ----------

export interface ScoutRow {
  champ: ChampId;
  /** taken (picked or banned) already */
  taken: boolean;
  /** shown number: a record like "18–6" or a percentage */
  label: string;
  /** good for the panel's reader (green) or bad (red) */
  tone: "good" | "bad" | "neutral";
  /** the team has already filled the roles this champion plays (not a real threat any more) */
  roleFilled?: boolean;
}

/** A team's most-played champions with its record on them (most games first). */
export function comfortPicks(idx: StatsIndex, d: DraftState, team: string, count = 5, side?: Side): ScoutRow[] {
  const taken = new Set(d.taken);
  return idx
    .pool()
    .concat(idx.stats.champions.map((c) => c.id))
    .filter((c, i, a) => a.indexOf(c) === i)
    .map((champ) => ({ champ, r: idx.teamRecord(team, champ) }))
    .filter((x) => x.r.games > 0)
    .sort((a, b) => b.r.games - a.r.games || b.r.wins - a.r.wins)
    .slice(0, count)
    .map(({ champ, r }) => ({
      champ,
      taken: taken.has(champ),
      label: `${r.wins}–${r.games - r.wins}`,
      // Neutral: a strong comfort pick is good news for one team and a threat to the other.
      tone: "neutral",
      roleFilled: side ? !fitsTeam(idx, d, side, champ) : undefined,
    }));
}

/** Champions a team loses to most when the opponent plays them (at least 3 games). */
export function strugglesAgainst(idx: StatsIndex, d: DraftState, team: string, count = 4): ScoutRow[] {
  const taken = new Set(d.taken);
  return idx.stats.champions
    .map((c) => ({ champ: c.id, r: idx.teamRecord(team, c.id) }))
    .filter((x) => x.r.vsGames >= 3 && x.r.vsWins * 2 < x.r.vsGames)
    .sort((a, b) => idx.teamVsRate(team, a.champ) - idx.teamVsRate(team, b.champ) || b.r.vsGames - a.r.vsGames)
    .slice(0, count)
    .map(({ champ, r }) => ({ champ, taken: taken.has(champ), label: `${r.vsWins}–${r.vsGames - r.vsWins}`, tone: "bad" }));
}

/** Without pro teams (solo queue): most-banned champions on this patch window. */
export function mostBanned(idx: StatsIndex, d: DraftState, count = 5): ScoutRow[] {
  const taken = new Set(d.taken);
  return idx
    .pool()
    .sort((a, b) => idx.banRate(b) - idx.banRate(a))
    .slice(0, count)
    .map((champ) => ({ champ, taken: taken.has(champ), label: `${Math.round(idx.banRate(champ) * 100)}%`, tone: "neutral" }));
}

/** Without pro teams: highest win rate champions with real games on this patch window. */
export function strongestNow(idx: StatsIndex, d: DraftState, count = 4): ScoutRow[] {
  const taken = new Set(d.taken);
  return idx
    .pool()
    .filter((c) => idx.games(c) >= 10)
    .sort((a, b) => idx.winRate(b) - idx.winRate(a))
    .slice(0, count)
    .map((champ) => ({ champ, taken: taken.has(champ), label: `${(idx.winRate(champ) * 100).toFixed(1)}%`, tone: "good" }));
}

/** Available champions that pair best with a side's picks (average duo win rate). */
export function bestPartners(idx: StatsIndex, d: DraftState, side: Side, count = 4): ScoutRow[] {
  const mine = d.teams[side].order;
  if (!mine.length || mine.length >= 5) return [];
  const taken = new Set(d.taken);
  return idx
    .pool()
    .filter((c) => !taken.has(c) && fitsTeam(idx, d, side, c))
    .map((champ) => {
      const pairs = mine.map((m) => idx.synergyOf(champ, m));
      return { champ, wr: pairs.reduce((s, p) => s + p.wr, 0) / pairs.length, games: pairs.reduce((s, p) => s + p.games, 0) };
    })
    .filter((x) => x.games >= 2 && x.wr > 0.5)
    .sort((a, b) => b.wr - a.wr)
    .slice(0, count)
    .map((x) => ({ champ: x.champ, taken: false, label: `${Math.round(x.wr * 100)}%`, tone: "good" }));
}

export interface AnswerGroup {
  /** the enemy pick being answered and its (provisional) lane */
  enemy: ChampId;
  lane: Lane;
  answers: ScoutRow[];
}

/**
 * Counters to the enemy's picks: for each champion `side`'s opponent has picked, the available
 * champions with the best lane matchup against it in its usual role (real games only). Uses the counter lookups,
 * which blend in solo queue games at half weight when the app has them (`StatsIndex.withSoloq`).
 * Lanes `side` can no longer fill are skipped (flex picks may move: see `canFitLanes`), and so are answers that
 * wouldn't fit the team.
 */
export function answersTo(idx: StatsIndex, d: DraftState, side: Side, perPick = 2, maxGroups = 3): AnswerGroup[] {
  const enemy = other(side);
  const taken = new Set(d.taken);
  const laneOf = new Map(Object.entries(d.teams[enemy].picks).map(([l, c]) => [c, l as Lane]));
  // A lane this side can no longer fill (even moving its flex picks) needs no answer: its counters could never go there.
  const mine = d.teams[side].order;
  return d.teams[enemy].order
    .map((foe) => ({ foe, lane: laneOf.get(foe) ?? idx.mainRole(foe)?.lane ?? ("mid" as Lane) }))
    .filter((g) => canFitLanes(idx, mine, g.lane))
    .slice(-maxGroups)
    .reverse()
    .map(({ foe, lane }) => {
      const answers = idx
        .pool()
        .filter((c) => !taken.has(c) && idx.counterRoleGames(c, lane) >= 10)
        .map((champ) => ({ champ, m: idx.laneMatchup(lane, champ, foe) }))
        .filter((x) => x.m.games >= 2 && x.m.wr > 0.5)
        .sort((a, b) => b.m.wr - a.m.wr)
        .slice(0, perPick)
        .map((x) => ({ champ: x.champ, taken: false, label: `${Math.round(x.m.wr * 100)}%`, tone: "good" as const }));
      return { enemy: foe, lane, answers };
    })
    .filter((g) => g.answers.length > 0);
}

// ---------- champion grid ----------

export interface PoolFilter {
  /** part of a champion name, any case */
  query?: string;
  /** only champions usually played in this lane; "all" or missing for no filter */
  position?: Lane | "all";
  /** Pro draft team pool: only champions this team has played, its most played first */
  team?: string;
}

export interface PoolEntry {
  champ: ChampId;
  /** picked or banned already: shown greyed, can't be hovered */
  taken: boolean;
}

/** The champion grid for the Draft screen: the pool, most played first, narrowed by the player's filters. */
export function filterPool(idx: StatsIndex, d: DraftState, f: PoolFilter): PoolEntry[] {
  const q = f.query?.trim().toLowerCase() ?? "";
  const { team } = f;
  const teamGames = (c: ChampId) => (team ? idx.teamRecord(team, c).games : 0);
  const champs = idx
    .pool()
    .filter((c) => idx.name(c).toLowerCase().includes(q))
    .filter((c) => !f.position || f.position === "all" || idx.mainRole(c)?.lane === f.position)
    .filter((c) => !team || teamGames(c) > 0);
  // Nearly every popular champion has a game or two for any team, so the filter alone leaves the first
  // rows unchanged. Ordering by the team's own games is what makes the pool visible. Ties keep pool order.
  if (team) champs.sort((x, y) => teamGames(y) - teamGames(x));
  return champs.map((champ) => ({ champ, taken: d.taken.includes(champ) }));
}
