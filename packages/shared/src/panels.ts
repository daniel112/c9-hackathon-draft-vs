/**
 * The stat panels on the Draft screen, between the stats banner and the action bar: which ones a
 * help level shows on a pick or ban turn, and the "Good picks right now" shortlist.
 * The booth only lays these out; every rule about what they say lives here.
 */
import type { ChampId, DraftState, ScoreBreakdown, Side } from "./types";
import type { StatsIndex } from "./stats";
import type { Tone } from "./banner";
import {
  answersTo,
  bestPartners,
  comfortPicks,
  mostBanned,
  recommendBans,
  strongestNow,
  strongestPicks,
  strugglesAgainst,
  type ScoutRow,
} from "./recommend";

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");

/** One line in a panel: a champion, one short reason ("" for Best bans: the heading says it), and the number behind it. */
export interface PanelEntry {
  champ: ChampId;
  /** one line, e.g. "Beats Gnar top" */
  reason: string;
  /** the number behind the reason, e.g. "64%", "7–3", "+3.2" */
  value?: string;
  tone?: Tone;
}

/** Most entries a shortlist or panel ever lists (the window may show fewer, never part of one). */
export const PANEL_CAP = 6;

const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
const TONES: Record<ScoutRow["tone"], Tone> = { good: "good", bad: "bad", neutral: "even" };

/**
 * "Good picks right now" for `side`: the strongest available pick first, then the best answers to the
 * enemy's latest picks, the best partners for `side`'s picks and its team's comfort picks. No taken
 * champions, no duplicates, one reason each, at most `cap`.
 */
export function goodPicks(idx: StatsIndex, d: DraftState, side: Side, cap = PANEL_CAP): PanelEntry[] {
  if (d.teams[side].order.length >= 5) return [];
  const taken = new Set(d.taken);
  const list: PanelEntry[] = [];
  const add = (e: PanelEntry) => {
    if (list.length < cap && !taken.has(e.champ) && !list.some((x) => x.champ === e.champ)) list.push(e);
  };
  for (const s of strongestPicks(idx, d, side, 1)) add({ champ: s.champ, reason: "Strongest pick right now", value: signed(s.gain), tone: s.gain > 0 ? "good" : "even" });
  for (const g of answersTo(idx, d, side, 1, 2))
    for (const a of g.answers) add({ champ: a.champ, reason: `Beats ${idx.name(g.enemy)} ${g.lane}`, value: a.label, tone: "good" });
  for (const r of bestPartners(idx, d, side, 2)) add({ champ: r.champ, reason: "Fits your team", value: r.label, tone: "good" });
  const team = d.teamIds?.[side];
  if (team) for (const r of comfortPicks(idx, d, team, cap, side)) if (!r.taken && !r.roleFilled) add({ champ: r.champ, reason: "Comfort pick", value: r.label });
  return list;
}

export type GoodPickTab = "strongest" | "counters" | "synergy" | "comfort";

/** One tab of "Good picks right now": its own list, so it needs no reason line (except Counters: whom it beats). */
export interface GoodPickTabList {
  tab: GoodPickTab;
  label: string;
  entries: PanelEntry[];
}

/**
 * "Good picks right now" split into tabs, so a player can look deeper at one kind of suggestion:
 * Best (biggest gain in draft score), Counters (beat the enemy's picks in every lane you still have open),
 * Synergy (pair well with your picks) and Comfort (your team's most played, for open roles; pro teams only).
 * Entries carry no reason (the tab says it) except Counters, which says whom each one beats.
 * Every tab holds at most `cap` entries except Counters: it answers every enemy pick in a lane this side can
 * still fill (their latest pick first, up to 3 each), so it can be longer and the screen scrolls it.
 */
export function goodPickTabs(idx: StatsIndex, d: DraftState, side: Side, cap = PANEL_CAP): GoodPickTabList[] {
  if (d.teams[side].order.length >= 5) return [];
  const taken = new Set(d.taken);
  const distinct = (es: PanelEntry[]) => es.filter((e, i) => !taken.has(e.champ) && es.findIndex((x) => x.champ === e.champ) === i);
  const unique = (es: PanelEntry[]) => distinct(es).slice(0, cap);
  const tabs: GoodPickTabList[] = [
    {
      tab: "strongest",
      label: "Best",
      entries: unique(strongestPicks(idx, d, side, cap).map((s) => ({ champ: s.champ, reason: "", value: signed(s.gain), tone: s.gain > 0 ? "good" : "even" }))),
    },
    {
      tab: "counters",
      label: "Counters",
      entries: distinct(
        answersTo(idx, d, side, 3, 5).flatMap((g) => g.answers.map((a) => ({ champ: a.champ, reason: `vs ${idx.name(g.enemy)} ${g.lane}`, value: a.label, tone: "good" as const }))),
      ),
    },
    { tab: "synergy", label: "Synergy", entries: unique(bestPartners(idx, d, side, cap).map((r) => ({ champ: r.champ, reason: "", value: r.label, tone: "good" }))) },
  ];
  const team = d.teamIds?.[side];
  if (team)
    tabs.push({
      tab: "comfort",
      label: "Comfort",
      entries: unique(comfortPicks(idx, d, team, cap + 4, side).filter((r) => !r.taken && !r.roleFilled).map((r) => ({ champ: r.champ, reason: "", value: r.label }))),
    });
  return tabs;
}

/** "Best bans" for `side`: what would help the enemy most if they picked it next, and by how much. */
export function bestBans(idx: StatsIndex, d: DraftState, side: Side, cap = PANEL_CAP): PanelEntry[] {
  return recommendBans(idx, d, side, cap).map((b) => ({ champ: b.champ, reason: "", value: signed(b.threat), tone: "bad" }));
}

/** Help-level flags the panels depend on (the Draft screen's `Assist`). */
export interface PanelHelp {
  /** "Good picks right now" and "Best bans" */
  suggestions: boolean;
  /** the stat panels at all */
  scoutPanels: boolean;
  /** the draft score panel */
  liveScore: boolean;
  /** counter info: who the enemy struggles against, their comfort picks, the solo queue versions */
  counters: boolean;
}

export type PanelKind = "goodPicks" | "bestBans" | "struggles" | "strongest" | "comfort" | "mostBanned" | "score";

/**
 * Which panels show, left to right. `teams`: Pro draft with pro teams (Solo queue has none, so it gets
 * the Solo queue versions of the middle panel).
 */
export function statPanels(help: PanelHelp, turn: "pick" | "ban", teams: boolean, fixed = false): PanelKind[] {
  const out: PanelKind[] = [];
  if (help.scoutPanels) {
    if (help.suggestions) out.push(turn === "pick" ? "goodPicks" : "bestBans");
    if (help.counters) {
      // vs the AI the other team's panels stay put all draft (both, whatever the turn); vs Friend they follow the turn.
      if (fixed) out.push(...((teams ? ["struggles", "comfort"] : ["strongest", "mostBanned"]) as PanelKind[]));
      else out.push(turn === "pick" ? (teams ? "struggles" : "strongest") : teams ? "comfort" : "mostBanned");
    }
  }
  if (help.liveScore) out.push("score");
  return out;
}

/** Score parts listed under the draft score, in order. Team history only exists with pro teams. */
export function scoreParts(teams: boolean): Exclude<keyof ScoreBreakdown, "total">[] {
  return ["champStrength", "laneMatchups", "synergy", "side", ...(teams ? (["teamHistory"] as const) : [])];
}

/** What one panel lists for `side`. Taken champions, and comfort picks for roles already filled, are left out. */
export function panelEntries(idx: StatsIndex, d: DraftState, side: Side, kind: PanelKind, cap = PANEL_CAP): PanelEntry[] {
  const enemyTeam = d.teamIds?.[other(side)];
  const rows = (rs: ScoutRow[], reason: (r: ScoutRow) => string, tone?: Tone): PanelEntry[] =>
    rs.filter((r) => !r.taken && !r.roleFilled).slice(0, cap).map((r) => ({ champ: r.champ, reason: reason(r), value: r.label, tone: tone ?? TONES[r.tone] }));
  switch (kind) {
    case "goodPicks":
      return goodPicks(idx, d, side, cap);
    case "bestBans":
      return bestBans(idx, d, side, cap);
    // Their losses are your chance: good news for the reader.
    case "struggles":
      return enemyTeam ? rows(strugglesAgainst(idx, d, enemyTeam, cap + 4), () => "record vs it", "good") : [];
    case "comfort":
      return enemyTeam ? rows(comfortPicks(idx, d, enemyTeam, cap + 4, other(side)), () => "record on it", "even") : [];
    case "strongest":
      return rows(strongestNow(idx, d, cap + 4), () => "Win rate this season");
    case "mostBanned":
      return rows(mostBanned(idx, d, cap + 4), () => "Ban rate this season", "even");
    case "score":
      return [];
  }
}
