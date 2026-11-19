import { describe, expect, it } from "vitest";
import {
  DRAFT_ORDER,
  LANES,
  StatsIndex,
  TRADE_LOCK_SECONDS,
  TRADE_PHASE_SECONDS,
  aiTrade,
  autoLanes,
  currentStep,
  pickChampion,
  newDraft,
  scoreTeam,
  swapLanes,
  tradesOpen,
  type DraftState,
  type StatsFile,
} from "./index";

// Synthetic fixture (not GRID data): champion cN plays lane N % 5.
const champs = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, name: `Champ ${i}` }));
const fixture: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: champs,
  champLane: champs.map((c, i) => ({ champ: c.id, patch: "15.1", lane: LANES[i % 5]!, games: 40, wins: 22 })),
  laneMatchups: [],
  synergy: [],
  draft: [],
};
const idx = new StatsIndex(fixture, "15.1");

/** A finished draft; blue's champions are rotated one lane off their real roles. */
function finished(): DraftState {
  const d = newDraft("15.1", "blue");
  return {
    ...d,
    step: DRAFT_ORDER.length,
    teams: {
      blue: { bans: [], order: [], picks: Object.fromEntries(LANES.map((l, i) => [l, `c${(i + 1) % 5}`])) },
      red: { bans: [], order: [], picks: Object.fromEntries(LANES.map((l, i) => [l, `c${i + 5}`])) },
    },
    taken: champs.map((c) => c.id),
  };
}

describe("trading phase", () => {
  it("60 seconds, trades close with 20 left", () => {
    expect(TRADE_PHASE_SECONDS).toBe(60);
    expect(TRADE_LOCK_SECONDS).toBe(20);
    expect(tradesOpen(21)).toBe(true);
    expect(tradesOpen(20)).toBe(false);
  });

  it("swaps two lanes on one team only, and only after the draft", () => {
    const d = finished();
    const s = swapLanes(d, "blue", "top", "mid");
    expect(s.teams.blue.picks.top).toBe(d.teams.blue.picks.mid);
    expect(s.teams.blue.picks.mid).toBe(d.teams.blue.picks.top);
    expect(s.teams.red).toEqual(d.teams.red);
    expect(() => swapLanes(newDraft("15.1", "blue"), "blue", "top", "mid")).toThrow(/locked in/);
  });

  it("AI trades its champions back to their roles (normal/hard), easy keeps them", () => {
    const d = finished();
    const before = scoreTeam(idx, "blue", d.teams.blue, d.teams.red).total;
    for (const level of ["normal", "hard"] as const) {
      const t = aiTrade(idx, d, "blue", level);
      expect(LANES.map((l) => t.draft.teams.blue.picks[l])).toEqual(["c0", "c1", "c2", "c3", "c4"]);
      expect(t.moves).toHaveLength(5);
      expect(scoreTeam(idx, "blue", t.draft.teams.blue, t.draft.teams.red).total).toBeGreaterThan(before);
    }
    expect(aiTrade(idx, d, "blue", "easy").moves).toEqual([]);
    // Already on-role: nothing to trade.
    expect(aiTrade(idx, finished(), "red", "hard").moves).toEqual([]);
  });
});

describe("no lanes during the draft", () => {
  it("fits picks to their pro roles whatever the pick order", () => {
    expect(autoLanes(idx, ["c2", "c0"])).toEqual({ mid: "c2", top: "c0" });
    expect(autoLanes(idx, ["c4", "c3", "c2", "c1", "c0"])).toEqual({ support: "c4", bot: "c3", mid: "c2", jungle: "c1", top: "c0" });
  });

  it("pickChampion keeps the pick order and re-fits lanes", () => {
    let d = newDraft("15.1", "blue");
    while (currentStep(d)?.type === "ban") d = pickChampion(idx, d, `c${9 - d.step}`); // 6 bans: c9..c4
    d = pickChampion(idx, d, "c3"); // blue
    expect(d.teams.blue.order).toEqual(["c3"]);
    expect(d.teams.blue.picks).toEqual({ bot: "c3" });
  });
});
