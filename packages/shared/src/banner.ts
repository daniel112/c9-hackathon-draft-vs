// The champion stats banner above the Draft grid: what it says about the hovered champion.
// Pure rules, so the UI only lays the tiles out.
import { autoLanes } from "./lanes";
import type { StatsIndex } from "./stats";
import { LANES, type ChampId, type DraftState, type Lane, type Side } from "./types";

/** Below this many pro games (all patches), the banner says the numbers are rough. */
export const LOW_DATA_GAMES = 20;
/** A win rate this far from 50% (either way) counts as good or bad; closer is even. */
export const TONE_MARGIN = 0.02;

export type Tone = "good" | "bad" | "even";

export interface BannerTile {
  key: "winRate" | "team" | "partner" | "lane";
  /** big value, e.g. "54%" or "7–3"; undefined = no games behind it (shown as a dash) */
  value?: string;
  /** under the value: what it is ("Pro win rate", "With Nami", "Into Ahri") or why it's empty */
  label: string;
  /** colour hint, also said in words by the UI for readers who can't see colour */
  tone?: Tone;
}

export interface Banner {
  champ: ChampId;
  name: string;
  /** the lane it's usually played in, across all patches */
  usualLane?: Lane;
  pickRate: number;
  banRate: number;
  /** pro games across all patches; under LOW_DATA_GAMES the numbers are rough */
  games: number;
  lowData: boolean;
  /** Whether solo queue games fill in its numbers (`StatsIndex.withSoloq`). */
  soloq: boolean;
  tiles: BannerTile[];
}

export interface BannerOptions {
  /**
   * Whose point of view: the drafting side on a pick turn, the other side on a ban turn
   * (a ban is about what the enemy would do with the champion).
   */
  view: Side;
  /** "your" when `view` is the person looking at the screen, else "their" (labels only) */
  whose: "your" | "their";
  /** the view side's pro team; undefined in Solo queue or with no team (no team record tile) */
  team?: string;
  /**
   * vs the AI: the other team. On a pick the team tile shows their record against the champion; on a ban
   * (`ban`) their own record playing it, since a ban is about how good they are with it.
   */
  enemyTeam?: string;
  /** the current turn is a ban (with `enemyTeam`: show the other team's record on the champion) */
  ban?: boolean;
  /** counter-pick information is on for this help level (lane opponent tile) */
  counters: boolean;
}

export const toneOf = (wr: number): Tone => (wr >= 0.5 + TONE_MARGIN ? "good" : wr <= 0.5 - TONE_MARGIN ? "bad" : "even");
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Everything the banner shows for one hovered champion. */
export function championBanner(idx: StatsIndex, draft: DraftState, champ: ChampId, o: BannerOptions): Banner {
  // All patches, like the win rate's fallback and the team record: the recent window alone is often thin.
  const games = idx.proGames(champ);
  const tiles: BannerTile[] = [winRateTile(idx, champ)];
  if (o.enemyTeam) tiles.push(o.ban ? teamTile(idx, champ, o.enemyTeam) : enemyTeamTile(idx, champ, o.enemyTeam));
  else if (o.team) tiles.push(teamTile(idx, champ, o.team));
  tiles.push(partnerTile(idx, draft, champ, o.view, o.whose));
  if (o.counters) tiles.push(laneTile(idx, draft, champ, o.view));
  return {
    champ,
    name: idx.name(champ),
    usualLane: idx.mainRole(champ)?.lane,
    pickRate: idx.pickRate(champ),
    banRate: idx.banRate(champ),
    games,
    lowData: games < LOW_DATA_GAMES,
    soloq: idx.soloqGames(champ) > 0,
    tiles,
  };
}

export function winRateTile(idx: StatsIndex, champ: ChampId): BannerTile {
  const wr = idx.winRate(champ);
  if (idx.games(champ) > 0) return { key: "winRate", value: pct(wr), label: "Pro win rate", tone: toneOf(wr) };
  // No pro picks on these patches: older pro games and solo queue (`withSoloq`) still give a rate.
  if (idx.proGames(champ) > 0 || idx.soloqGames(champ) > 0) return { key: "winRate", value: pct(wr), label: "Win rate · few pro games", tone: toneOf(wr) };
  return { key: "winRate", label: "Pro win rate · no games" };
}

/**
 * The team's own record with the champion (all patches), e.g. "7–3". Labelled with the team's name,
 * so it's clear whose record it is on a ban turn too.
 */
export function teamTile(idx: StatsIndex, champ: ChampId, team: string): BannerTile {
  const r = idx.teamRecord(team, champ);
  const name = idx.teamName(team);
  const label = `${name} record on it`;
  if (r.games === 0) return { key: "team", label: `${name} · never played` };
  return { key: "team", value: `${r.wins}–${r.games - r.wins}`, label, tone: toneOf(r.wins / r.games) };
}

/**
 * The other team's record against the champion (all patches), e.g. "2–5": games where the champion was on
 * the other side. Good (for you) when they lost most of them.
 */
export function enemyTeamTile(idx: StatsIndex, champ: ChampId, team: string): BannerTile {
  const r = idx.teamRecord(team, champ);
  const name = idx.teamName(team);
  if (r.vsGames === 0) return { key: "team", label: `${name} · never faced it` };
  return { key: "team", value: `${r.vsWins}–${r.vsGames - r.vsWins}`, label: `${name} record vs it`, tone: toneOf(1 - r.vsWins / r.vsGames) };
}

/**
 * Win rate alongside one of the view side's picks: the pick they've played together most often
 * (most games = most trustworthy), ties broken by the better win rate.
 */
export function partnerTile(idx: StatsIndex, draft: DraftState, champ: ChampId, view: Side, whose: "your" | "their"): BannerTile {
  const picks = draft.teams[view].order.filter((c) => c !== champ);
  if (picks.length === 0) return { key: "partner", label: `With ${whose} picks · none yet` };
  let best: { with: ChampId; wr: number; games: number } | undefined;
  for (const p of picks) {
    const s = idx.synergyOf(champ, p);
    if (s.games > 0 && (!best || s.games > best.games || (s.games === best.games && s.wr > best.wr))) best = { with: p, ...s };
  }
  if (!best) return { key: "partner", label: `With ${whose} picks · no games together` };
  return { key: "partner", value: pct(best.wr), label: `With ${idx.name(best.with)}`, tone: toneOf(best.wr) };
}

/**
 * The lane this champion would take for the view side: the same best fit the scoring uses, with the
 * side's picks re-fitted around it (a top laner joining a team that has a flex top still plays top).
 * Undefined when the side already has five picks.
 */
export function bannerLane(idx: StatsIndex, draft: DraftState, champ: ChampId, view: Side): Lane | undefined {
  const order = draft.teams[view].order.filter((c) => c !== champ);
  if (order.length >= LANES.length) return undefined;
  const fit = autoLanes(idx, [...order, champ]);
  return LANES.find((l) => fit[l] === champ);
}

/** Win rate into the enemy's champion in that lane, only once the enemy has one there. */
export function laneTile(idx: StatsIndex, draft: DraftState, champ: ChampId, view: Side): BannerTile {
  const lane = bannerLane(idx, draft, champ, view);
  const foe = lane ? draft.teams[view === "blue" ? "red" : "blue"].picks[lane] : undefined;
  if (!lane || !foe) return { key: "lane", label: lane ? `Lane opponent · no ${lane === "bot" ? "bot laner" : lane} yet` : "Lane opponent" };
  const m = idx.laneMatchup(lane, champ, foe);
  if (m.games === 0) return { key: "lane", label: `Into ${idx.name(foe)} · no games` };
  return { key: "lane", value: pct(m.wr), label: `Into ${idx.name(foe)}`, tone: toneOf(m.wr) };
}
