import { describe, expect, it } from "vitest";
import { AI_MIN_TURN_MS, LANES, StatsIndex, aiThinkMs, createRng, newDraft, planAiTurn, type AiLevel, type StatsFile } from "./index";

// Synthetic fixture (not GRID data): champion cN plays lane N % 5.
const champs = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `Champ ${i}` }));
const fixture: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: champs,
  champLane: champs.map((c, i) => ({ champ: c.id, patch: "15.1", lane: LANES[i % 5]!, games: 40, wins: 18 + (i % 7) })),
  laneMatchups: [],
  synergy: [],
  draft: [],
};
const idx = new StatsIndex(fixture, "15.1");

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const samples = (pace: AiLevel) => {
  const rng = createRng(7);
  return Array.from({ length: 2000 }, () => aiThinkMs(pace, 30, rng));
};

describe("AI pacing", () => {
  it("takes 4 s at least and locks in up to 1 s before the clock runs out", () => {
    for (const pace of ["easy", "normal", "hard"] as const) {
      const xs = samples(pace);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(AI_MIN_TURN_MS);
      expect(Math.max(...xs)).toBeLessThanOrEqual(29_000);
      expect(Math.max(...xs)).toBeGreaterThan(27_000); // the late lock-in does happen
    }
  });

  it("harder levels lean fast, Easy leans slow", () => {
    const [easy, normal, hard] = (["easy", "normal", "hard"] as const).map((p) => median(samples(p))) as [number, number, number];
    expect(easy).toBeGreaterThan(18_000);
    expect(normal).toBeLessThan(easy);
    expect(hard).toBeLessThan(normal);
    expect(hard).toBeLessThan(10_000);
  });

  it("plans hovers that end on the champion it locks in", () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const pace of ["easy", "normal", "hard"] as const) {
        const d = newDraft("15.1", "blue");
        const plan = planAiTurn(idx, d, { strength: "hard", pace, turnSeconds: 30, rng: createRng(seed) });
        const last = plan.hovers.at(-1)!;
        expect(last.champ).toBe(plan.champ);
        expect(last.atMs).toBeLessThan(plan.lockAtMs);
        expect(plan.hovers.length).toBeLessThanOrEqual(3);
        expect(new Set(plan.hovers.map((h) => h.champ)).size).toBe(plan.hovers.length);
        plan.hovers.forEach((h, i) => {
          expect(d.taken).not.toContain(h.champ);
          if (i) expect(h.atMs).toBeGreaterThan(plan.hovers[i - 1]!.atMs);
        });
      }
    }
  });

  it("sometimes changes its mind, and the same seed replays the same turn", () => {
    const d = newDraft("15.1", "blue");
    const plans = Array.from({ length: 100 }, (_, s) => planAiTurn(idx, d, { strength: "hard", pace: "easy", turnSeconds: 30, rng: createRng(s) }));
    expect(plans.some((p) => p.hovers.length > 1)).toBe(true);
    expect(plans.some((p) => p.hovers.length === 1)).toBe(true);
    const again = planAiTurn(idx, d, { strength: "hard", pace: "easy", turnSeconds: 30, rng: createRng(42) });
    expect(again).toEqual(plans[42]);
  });
});
