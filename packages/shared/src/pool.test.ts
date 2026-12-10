import { describe, expect, it } from "vitest";
import { StatsIndex, filterPool, newDraft, pickChampion, type StatsFile } from "./index";

// Made-up champions (not GRID data). Most played first, so the pool order is the order below.
const champs = [
  { id: "aatrox", name: "Aatrox", lane: "top", games: 60 },
  { id: "ahri", name: "Ahri", lane: "mid", games: 50 },
  { id: "leesin", name: "Lee Sin", lane: "jungle", games: 40 },
  { id: "leona", name: "Leona", lane: "support", games: 30 },
  { id: "orianna", name: "Orianna", lane: "mid", games: 20 },
] as const;
const stats: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: champs.map(({ id, name }) => ({ id, name })),
  champLane: [
    ...champs.map((c) => ({ champ: c.id, patch: "15.1", lane: c.lane, games: c.games, wins: c.games / 2 })),
    // Ahri is sometimes flexed top, but is usually mid.
    { champ: "ahri", patch: "15.1", lane: "top", games: 5, wins: 2 },
  ],
  laneMatchups: [],
  synergy: [],
  draft: [],
  teams: [{ id: "t1", name: "Team One", games: 40, wins: 20 }],
  teamChamps: [
    { team: "t1", champ: "ahri", games: 4, wins: 3, vsGames: 0, vsWins: 0 },
    { team: "t1", champ: "orianna", games: 2, wins: 1, vsGames: 0, vsWins: 0 },
    { team: "t1", champ: "leona", games: 6, wins: 3, vsGames: 0, vsWins: 0 },
    // Played against Aatrox, never as it: not in the team's pool.
    { team: "t1", champ: "aatrox", games: 0, wins: 0, vsGames: 3, vsWins: 1 },
  ],
};
const idx = new StatsIndex(stats, "15.1");
const fresh = newDraft("15.1", "blue");
const ids = (rows: { champ: string }[]) => rows.map((r) => r.champ);

describe("filterPool", () => {
  it("shows every champion, most played first, with no filters", () => {
    expect(ids(filterPool(idx, fresh, {}))).toEqual(["aatrox", "ahri", "leesin", "leona", "orianna"]);
  });

  it("search matches part of a name, ignoring case", () => {
    expect(ids(filterPool(idx, fresh, { query: "LE" }))).toEqual(["leesin", "leona"]);
    expect(ids(filterPool(idx, fresh, { query: "e s" }))).toEqual(["leesin"]);
    expect(ids(filterPool(idx, fresh, { query: "  ahr " }))).toEqual(["ahri"]);
    expect(filterPool(idx, fresh, { query: "zed" })).toEqual([]);
  });

  it("position filter keeps champions whose usual lane it is", () => {
    expect(ids(filterPool(idx, fresh, { position: "mid" }))).toEqual(["ahri", "orianna"]);
    // Ahri has a few top games but is usually mid, so she isn't listed under top.
    expect(ids(filterPool(idx, fresh, { position: "top" }))).toEqual(["aatrox"]);
    expect(filterPool(idx, fresh, { position: "bot" })).toEqual([]);
  });

  it("team pool keeps champions that team has played, its most played first", () => {
    // Team One: Leona 6 games, Ahri 4, Orianna 2. Overall, Ahri is played more than Leona.
    expect(ids(filterPool(idx, fresh, { team: "t1" }))).toEqual(["leona", "ahri", "orianna"]);
  });

  it("search, position and team pool combine", () => {
    expect(ids(filterPool(idx, fresh, { query: "o", position: "mid", team: "t1" }))).toEqual(["orianna"]);
    expect(ids(filterPool(idx, fresh, { query: "a", position: "all", team: "t1" }))).toEqual(["leona", "ahri", "orianna"]);
    expect(filterPool(idx, fresh, { query: "lee", position: "jungle", team: "t1" })).toEqual([]);
  });

  it("taken champions stay in the list, marked as taken", () => {
    const banned = pickChampion(idx, fresh, "ahri");
    expect(filterPool(idx, banned, { position: "mid" })).toEqual([
      { champ: "ahri", taken: true },
      { champ: "orianna", taken: false },
    ]);
  });
});
