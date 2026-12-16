import { describe, expect, it } from "vitest";
import { LOW_DATA_GAMES, StatsIndex, championBanner, newDraft, type Banner, type DraftState, type Lane, type StatsFile } from "./index";

// Made-up champions and numbers (not GRID data).
const champs = [
  { id: "aatrox", name: "Aatrox", lane: "top", games: 60, wins: 36 },
  { id: "gnar", name: "Gnar", lane: "top", games: 50, wins: 20 },
  { id: "ahri", name: "Ahri", lane: "mid", games: 50, wins: 25 },
  { id: "leona", name: "Leona", lane: "support", games: 40, wins: 20 },
  { id: "jinx", name: "Jinx", lane: "bot", games: 40, wins: 20 },
  { id: "rare", name: "Rare", lane: "jungle", games: 6, wins: 3 },
  { id: "jayce", name: "Jayce", lane: "top", games: 20, wins: 10 },
] as const;
const stats: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: [...champs.map(({ id, name }) => ({ id, name })), { id: "ghost", name: "Ghost" }],
  champLane: [
    ...champs.map((c) => ({ champ: c.id, patch: "15.1", lane: c.lane, games: c.games, wins: c.wins })),
    // Jayce flexes: as often mid as top.
    { champ: "jayce", patch: "15.1", lane: "mid", games: 20, wins: 10 },
  ],
  // Aatrox beats Gnar top 9 times in 10.
  laneMatchups: [{ lane: "top", a: "aatrox", b: "gnar", patch: "15.1", games: 10, aWins: 9 }],
  // Leona with Jinx: 12 games; Leona with Ahri: 3 games.
  synergy: [
    { a: "jinx", b: "leona", patch: "15.1", games: 12, wins: 9 },
    { a: "ahri", b: "leona", patch: "15.1", games: 3, wins: 0 },
  ],
  draft: [],
  teams: [
    { id: "t1", name: "Team One", games: 40, wins: 20 },
    { id: "t2", name: "Team Two", games: 40, wins: 20 },
  ],
  teamChamps: [
    { team: "t1", champ: "aatrox", games: 10, wins: 7, vsGames: 0, vsWins: 0 },
    { team: "t2", champ: "aatrox", games: 4, wins: 1, vsGames: 7, vsWins: 2 },
  ],
};
const idx = new StatsIndex(stats, "15.1");

/** A draft with these picks already in each side's lanes (lanes as the hidden best fit would set them). */
function withPicks(blue: Partial<Record<Lane, string>>, red: Partial<Record<Lane, string>> = {}): DraftState {
  const d = newDraft("15.1", "blue", { blue: "t1", red: "t2" });
  d.teams.blue = { bans: [], order: Object.values(blue) as string[], picks: blue };
  d.teams.red = { bans: [], order: Object.values(red) as string[], picks: red };
  return d;
}
const keys = (b: Banner) => b.tiles.map((t) => t.key);
const tile = (b: Banner, key: string) => b.tiles.find((t) => t.key === key)!;
const pro = { view: "blue" as const, whose: "your" as const, team: "t1", counters: true };

describe("championBanner", () => {
  it("shows the name, usual lane, pick and ban rates and all four tiles in Pro draft", () => {
    const b = championBanner(idx, withPicks({}), "aatrox", pro);
    expect(b).toMatchObject({ name: "Aatrox", usualLane: "top", pickRate: 0.6, lowData: false });
    expect(keys(b)).toEqual(["winRate", "team", "partner", "lane"]);
  });

  it("a champion with no games shows dashes and neutral labels, never a number", () => {
    const b = championBanner(idx, withPicks({ bot: "jinx" }, { top: "aatrox" }), "ghost", pro);
    expect(b.lowData).toBe(true);
    for (const t of b.tiles) {
      expect(t.value).toBeUndefined();
      expect(t.tone).toBeUndefined();
    }
    expect(tile(b, "winRate").label).toBe("Pro win rate · no games");
    expect(tile(b, "team").label).toBe("Team One · never played");
    expect(tile(b, "partner").label).toBe("With your picks · no games together");
  });

  it("flags low data under the threshold", () => {
    expect(championBanner(idx, withPicks({}), "rare", pro)).toMatchObject({ games: 6, lowData: true });
    expect(LOW_DATA_GAMES).toBeGreaterThan(6);
  });

  it("team record: the side's own record, absent with no team (Solo queue)", () => {
    expect(tile(championBanner(idx, withPicks({}), "aatrox", pro), "team")).toMatchObject({ value: "7–3", tone: "good" });
    expect(keys(championBanner(idx, withPicks({}), "aatrox", { ...pro, team: undefined }))).toEqual(["winRate", "partner", "lane"]);
  });

  it("vs the AI: the other team's record against the champion, good when they mostly lost", () => {
    const b = championBanner(idx, withPicks({}), "aatrox", { ...pro, enemyTeam: "t2" });
    expect(keys(b)).toEqual(["winRate", "team", "partner", "lane"]);
    expect(tile(b, "team")).toMatchObject({ value: "2–5", label: "Team Two record vs it", tone: "good" });
    expect(tile(championBanner(idx, withPicks({}), "gnar", { ...pro, enemyTeam: "t2" }), "team")).toEqual({ key: "team", label: "Team Two · never faced it" });
  });

  it("vs the AI on a ban turn: the other team's own record on the champion", () => {
    const b = championBanner(idx, withPicks({}), "aatrox", { ...pro, enemyTeam: "t2", ban: true });
    expect(tile(b, "team")).toMatchObject({ value: "1–3", label: "Team Two record on it", tone: "bad" });
  });

  it("partner: the pick played alongside most often", () => {
    const b = championBanner(idx, withPicks({ mid: "ahri", bot: "jinx" }), "leona", pro);
    expect(tile(b, "partner")).toMatchObject({ label: "With Jinx", tone: "good" });
    expect(tile(b, "partner").value).toMatch(/%$/);
    expect(tile(championBanner(idx, withPicks({}), "leona", pro), "partner")).toEqual({ key: "partner", label: "With your picks · none yet" });
  });

  it("lane opponent: a value only when the enemy has a champion in that lane", () => {
    const absent = championBanner(idx, withPicks({}, { mid: "ahri" }), "aatrox", pro);
    expect(tile(absent, "lane")).toEqual({ key: "lane", label: "Lane opponent · no top yet" });
    const present = championBanner(idx, withPicks({}, { top: "gnar" }), "aatrox", pro);
    expect(tile(present, "lane")).toMatchObject({ label: "Into Gnar", tone: "good" });
    expect(tile(present, "lane").value).toMatch(/%$/);
    // The other way round it's a losing matchup.
    const gnar = championBanner(idx, withPicks({}, { top: "aatrox" }), "gnar", pro);
    expect(tile(gnar, "lane").tone).toBe("bad");
  });

  it("lane opponent: the lane it would take once the side's picks are re-fitted around it", () => {
    // Blue's Jayce sits top for now, but moves mid when Aatrox (top only) joins, so Aatrox faces Gnar.
    const b = championBanner(idx, withPicks({ top: "jayce" }, { top: "gnar" }), "aatrox", pro);
    expect(tile(b, "lane").label).toBe("Into Gnar");
  });

  it("lane opponent tile is absent when counter-pick information is off", () => {
    const b = championBanner(idx, withPicks({}, { top: "gnar" }), "aatrox", { ...pro, counters: false });
    expect(keys(b)).toEqual(["winRate", "team", "partner"]);
  });

  it("from the enemy's point of view on a ban turn: their record and their picks", () => {
    // Blue is banning, so the banner looks at red (Team Two).
    const b = championBanner(idx, withPicks({ top: "gnar" }, { bot: "jinx" }), "aatrox", { view: "red", whose: "their", team: "t2", counters: true });
    expect(tile(b, "team")).toMatchObject({ value: "1–3", label: "Team Two record on it", tone: "bad" });
    expect(tile(b, "partner").label).toBe("With their picks · no games together");
    // Red's Aatrox would face blue's Gnar top.
    expect(tile(b, "lane").label).toBe("Into Gnar");
  });
});
