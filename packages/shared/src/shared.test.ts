import { describe, expect, it } from "vitest";
import {
  DRAFT_ORDER,
  StatsIndex,
  aiMove,
  pickChampion,
  createRng,
  isDraftDone,
  newDraft,
  scoreDraft,
  latestSeason,
  patchLabel,
  seasonIndex,
  simulateGame,
  smooth,
  type StatsFile,
} from "./index";

// Synthetic fixture (not GRID data): 25 champions (a draft uses 20), 2 patches.
const champs = Array.from({ length: 25 },(_, i) => ({ id: `c${i}`, name: `Champ ${i}` }));
const lanes = ["top", "jungle", "mid", "bot", "support"] as const;
const fixture: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1", "15.2"],
  gamesByPatch: { "15.1": 50, "15.2": 50 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 55 }, red: { games: 100, wins: 45 } },
  champions: champs,
  champLane: champs.flatMap((c, i) =>
    ["15.1", "15.2"].map((patch) => ({ champ: c.id, patch, lane: lanes[i % 5]!, games: 20, wins: i === 0 ? 16 : 10 })),
  ),
  laneMatchups: [{ lane: "top", a: "c0", b: "c5", patch: "15.2", games: 30, aWins: 24 }],
  synergy: [{ a: "c0", b: "c1", patch: "15.2", games: 30, wins: 21 }],
  draft: [{ champ: "c0", patch: "15.2", bans: 30, firstPicks: 5 }],
};

describe("smoothing", () => {
  it("pulls small samples toward 50%", () => {
    expect(smooth(3, 3, 20)).toBeCloseTo(13 / 23);
    expect(smooth(0, 0, 20)).toBe(0.5);
  });
});

describe("StatsIndex", () => {
  const idx = new StatsIndex(fixture, "15.2");
  it("weights the target patch fully and earlier patches less", () => {
    expect(idx.weights.get("15.2")).toBe(1);
    expect(idx.weights.get("15.1")).toBeCloseTo(0.6);
  });
  it("scores a draft on the whole latest season, every patch counting fully", () => {
    const stats: StatsFile = {
      ...fixture,
      patches: ["15.1", "15.2", "16.1", "16.2", "16.3"],
      gamesByPatch: { "15.1": 50, "15.2": 50, "16.1": 10, "16.2": 20, "16.3": 5 },
    };
    expect(latestSeason(stats)).toEqual({ season: "16", id: "16.x", label: "2026 season", patches: ["16.1", "16.2", "16.3"], games: 35 });
    const season = seasonIndex(stats);
    expect([...season.weights]).toEqual([["16.3", 1], ["16.2", 1], ["16.1", 1]]);
    expect(patchLabel("16.x")).toBe("2026 season");
    expect(patchLabel("15.8")).toBe("Patch 15.8");
  });
  it("matchups are symmetric", () => {
    const ab = idx.laneMatchup("top", "c0", "c5").wr;
    const ba = idx.laneMatchup("top", "c5", "c0").wr;
    expect(ab + ba).toBeCloseTo(1);
    expect(ab).toBeGreaterThan(0.5);
  });
});

describe("draft + scoring + ai + sim", () => {
  it("plays a full AI vs AI draft deterministically", () => {
    const idx = new StatsIndex(fixture, "15.2");
    const run = () => {
      const rng = createRng(42);
      let d = newDraft("15.2", "blue");
      while (!isDraftDone(d)) {
        const m = aiMove(idx, d, "normal", rng);
        d = pickChampion(idx, d, m.champ);
      }
      return d;
    };
    const d = run();
    expect(d.step).toBe(DRAFT_ORDER.length);
    expect(Object.keys(d.teams.blue.picks)).toHaveLength(5);
    expect(new Set(d.taken).size).toBe(d.taken.length);
    expect(run()).toEqual(d);

    const r = scoreDraft(idx, d);
    expect(r.blueWinChance).toBeGreaterThan(0);
    expect(r.blueWinChance).toBeLessThan(1);
    const sim = simulateGame(idx, d, r.blueWinChance, 7);
    expect(simulateGame(idx, d, r.blueWinChance, 7)).toEqual(sim);
    expect(sim.events.at(-1)!.side).toBe(sim.winner);
  });
});
