import { describe, expect, it } from "vitest";
import { StatsIndex, newDraft, scoreDraft, type StatsFile } from "./index";

// Blue side wins 60% overall: a general edge of +0.10 for blue, −0.10 for red.
const stats: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 60 }, red: { games: 100, wins: 40 } },
  champions: [],
  champLane: [],
  laneMatchups: [],
  synergy: [],
  draft: [],
  teams: [
    // Wins 50% overall, 80% on blue (16–4) and 20% on red (4–16).
    { id: "blueTeam", name: "Blue Lovers", games: 40, wins: 20, sides: { blue: { games: 20, wins: 16 }, red: { games: 20, wins: 4 } } },
    // Built before side records were counted.
    { id: "old", name: "Old Row", games: 40, wins: 20 },
    // Never played red.
    { id: "noRed", name: "No Red", games: 10, wins: 5, sides: { blue: { games: 10, wins: 5 }, red: { games: 0, wins: 0 } } },
  ],
  teamChamps: [],
};
const idx = new StatsIndex(stats, "15.1");

describe("side advantage per team", () => {
  it("uses the general blue-side rate without a team", () => {
    expect(idx.sideEdge("blue").edge).toBeCloseTo(0.1);
    expect(idx.sideEdge("red").edge).toBeCloseTo(-0.1);
  });

  it("pulls a team's own side edge toward the general one", () => {
    // Raw blue edge 0.8 − 0.5 = 0.3 over 20 games, general 0.1 at k = 20: (0.3·20 + 0.1·20) / 40 = 0.2.
    expect(idx.sideEdge("blue", "blueTeam").edge).toBeCloseTo(0.2);
    expect(idx.sideEdge("red", "blueTeam").edge).toBeCloseTo(-0.2);
    expect(idx.sideEdge("blue", "blueTeam").record).toMatchObject({ games: 20, wins: 16, overall: 0.5 });
  });

  it("falls back to the general edge for old rows and an unplayed side", () => {
    expect(idx.sideEdge("blue", "old").edge).toBeCloseTo(0.1);
    expect(idx.sideEdge("red", "noRed").edge).toBeCloseTo(-0.1);
  });

  it("scores half the edge in points", () => {
    const withTeams = scoreDraft(idx, newDraft("15.1", "blue", { blue: "blueTeam", red: "old" }));
    expect(withTeams.blue.side).toBeCloseTo(10);
    expect(withTeams.red.side).toBeCloseTo(-5);
    const noTeams = scoreDraft(idx, newDraft("15.1", "blue"));
    expect(noTeams.blue.side).toBeCloseTo(5);
    expect(noTeams.red.side).toBeCloseTo(-5);
  });
});
