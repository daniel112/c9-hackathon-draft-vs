import { describe, expect, it } from "vitest";
import { StatsIndex, newDraft, simulateGame, type GameTempo, type StatsFile } from "./index";

// Synthetic fixture (not GRID data): 10 champions and a made-up kill tempo.
const champs = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, name: `Champ ${i}` }));
const lanes = ["top", "jungle", "mid", "bot", "support"] as const;
// 1,000 games, all still running at minute 30 and none after 34; 1 fight a minute (so ~30 fights a game).
const tempo: GameTempo = {
  gamesAt: Array.from({ length: 46 }, (_, m) => (m <= 30 ? 1000 : m <= 34 ? 1000 - (m - 30) * 250 : 0)),
  fightsAt: Array.from({ length: 46 }, (_, m) => (m <= 34 ? 1000 - Math.max(0, m - 30) * 250 : 0)),
  fightSizes: [
    { a: 1, b: 0, count: 6 },
    { a: 3, b: 1, count: 2 },
    { a: 2, b: 2, count: 2 },
  ],
};
const stats: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: champs,
  champLane: [],
  laneMatchups: [],
  synergy: [],
  draft: [],
  tempo,
};
const idx = new StatsIndex(stats, "15.1");
const d = newDraft("15.1", "blue");
lanes.forEach((l, i) => {
  d.teams.blue.picks[l] = `c${i}`;
  d.teams.red.picks[l] = `c${i + 5}`;
});
const games = (p: number, n = 2000) => Array.from({ length: n }, (_, s) => simulateGame(idx, d, p, s + 1));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("simulated game", () => {
  it("has as many kills as the real tempo says", () => {
    // ~30 fights a game, averaging (6·1 + 2·4 + 2·4) / 10 = 2.2 kills a fight: about 66 kills.
    const kills = mean(games(0.5, 500).map((g) => g.kills.blue + g.kills.red));
    expect(kills).toBeGreaterThan(55);
    expect(kills).toBeLessThan(75);
  });

  it("counts kills on both sides of a fight, and the totals match the events", () => {
    for (const g of games(0.6, 50)) {
      const fromEvents = g.events
        .filter((e) => e.kind === "kill")
        .reduce((k, e) => ({ blue: k.blue + (e.kills?.blue ?? 0), red: k.red + (e.kills?.red ?? 0) }), { blue: 0, red: 0 });
      expect(fromEvents).toEqual(g.kills);
    }
    expect(games(0.5, 50).some((g) => g.events.some((e) => e.kills && e.kills.blue === 2 && e.kills.red === 2))).toBe(true);
  });

  it("draws game length from the real lengths, and the winner ends it", () => {
    for (const g of games(0.5, 200)) {
      expect(g.durationMin).toBeGreaterThanOrEqual(30);
      expect(g.durationMin).toBeLessThanOrEqual(37);
      expect(g.events.at(-1)!.side).toBe(g.winner);
    }
  });

  it("wins as often as the win chance says", () => {
    for (const p of [0.3, 0.6, 0.8]) {
      const blue = mean(games(p).map((g) => (g.winner === "blue" ? 1 : 0)));
      expect(Math.abs(blue - p)).toBeLessThan(0.04);
    }
  });

  it("replays the same game from the same seed", () => {
    expect(simulateGame(idx, d, 0.6, 42)).toEqual(simulateGame(idx, d, 0.6, 42));
  });
});
