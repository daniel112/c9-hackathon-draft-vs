import { describe, expect, it } from "vitest";
import { DRAFT_ORDER, LANES, liveObjectives, minimapFrame, newDraft, rolePosition, toMinimap, type PositionsFile, type SimEvent } from "./index";

// Made-up map data in Riot units (not GRID).
const pos: PositionsFile = {
  version: 1,
  generatedAt: "test",
  games: 1,
  map: { min: { x: 0, y: 0 }, max: { x: 15000, y: 15000 } },
  structures: [
    { id: "red-turret-top-1", type: "tower", side: "red", lane: "top", tier: 1, x: 4300, y: 13900 },
    { id: "blue-nexus", type: "nexus", side: "blue", lane: "base", tier: 0, x: 1500, y: 1500 },
    { id: "red-nexus", type: "nexus", side: "red", lane: "base", tier: 0, x: 13200, y: 13200 },
  ],
  objectives: { dragon: { x: 10000, y: 4600 }, baron: { x: 5000, y: 10400 } },
  roles: Object.fromEntries(
    (["blue", "red"] as const).flatMap((side) =>
      LANES.flatMap((lane, i) => [0, 5, 10].map((m) => [`${side}|${lane}|${m}`, [1000 * (i + 1), 1000 * (i + 1) + m]])),
    ),
  ),
  deaths: { "8": [7000, 7000] },
};

const draft = (() => {
  const d = newDraft("15.1", "blue");
  const picks = (p: string) => Object.fromEntries(LANES.map((l, i) => [l, `${p}${i}`]));
  return {
    ...d,
    step: DRAFT_ORDER.length,
    teams: { blue: { bans: [], order: [], picks: picks("b") }, red: { bans: [], order: [], picks: picks("r") } },
  };
})();

describe("minimap", () => {
  it("places roles from the nearest minute with data", () => {
    expect(rolePosition(pos, "blue", "mid", 5, 1)).toEqual({ x: 3000, y: 3005 });
    expect(rolePosition(pos, "blue", "mid", 6, 1)).toEqual({ x: 3000, y: 3005 });
    expect(toMinimap(pos, { x: 0, y: 0 })).toEqual({ left: 0, top: 1 });
  });

  it("gathers a kill at a death spot and marks the victim dead", () => {
    const events: SimEvent[] = [{ minute: 8, side: "blue", kind: "kill", killer: "b2", victim: "r2", text: "" }];
    const f = minimapFrame(pos, draft, events, 1, 3);
    expect(f.play).toMatchObject({ kind: "kill", x: 7000, y: 7000 });
    const victim = f.champions.find((c) => c.champ === "r2")!;
    expect(victim.alive).toBe(false);
    const killer = f.champions.find((c) => c.champ === "b2")!;
    expect(Math.hypot(killer.x - 7000, killer.y - 7000)).toBeLessThan(500);
    expect(minimapFrame(pos, draft, events, 1, 3)).toEqual(f);
  });

  it("tracks destroyed structures and objective plays", () => {
    const events: SimEvent[] = [
      { minute: 14, side: "blue", kind: "tower", structures: ["red-turret-top-1"], text: "" },
      { minute: 20, side: "red", kind: "dragon", text: "" },
    ];
    expect(minimapFrame(pos, draft, events, 0, 1).destroyed.size).toBe(0);
    const f = minimapFrame(pos, draft, events, 2, 1);
    expect([...f.destroyed]).toEqual(["red-turret-top-1"]);
    expect(f.play).toMatchObject({ kind: "dragon", x: 10000, y: 4600 });
    expect(f.champions.find((c) => c.side === "red" && c.lane === "jungle")!.active).toBe(true);
  });
});

describe("live objectives", () => {
  const ev = (minute: number, kind: SimEvent["kind"], side: "blue" | "red" = "blue"): SimEvent => ({ minute, kind, side, text: "" });
  const events: SimEvent[] = [
    ev(7, "grubs"),
    ev(8, "dragon"),
    ev(16, "herald"),
    ev(14, "dragon"),
    ev(19, "dragon"),
    ev(24, "dragon"), // blue's fourth: Soul
    ev(27, "baron"),
    ev(31, "dragon", "red"), // after the Soul: an Elder
  ].sort((a, b) => a.minute - b.minute);
  const at = (minute: number) => liveObjectives(events, events.filter((e) => e.minute <= minute).length, minute);

  it("spawns objectives on their timers and removes them when taken", () => {
    expect(at(4)).toEqual([]);
    expect(at(5)).toEqual(["dragon"]);
    expect(at(6)).toEqual(["dragon", "grubs"]);
    expect(at(7)).toEqual(["dragon"]); // grubs taken
    expect(at(8)).toEqual([]); // drake taken
    expect(at(13)).toContain("dragon"); // respawned 5 minutes later
    expect(at(15)).toEqual(["herald"]); // drake taken at 14, Herald up
    expect(at(20)).toEqual([]); // Herald taken at 16, drake at 19 (next at 24)
    expect(at(25)).toEqual(["baron"]); // Soul at 24: no more drakes; Baron up
    expect(at(29)).toEqual([]); // Baron taken at 27, back at 33
    expect(at(30)).toEqual(["elder"]); // Elder 6 minutes after the Soul
    expect(at(31)).toEqual([]); // Elder taken
    expect(at(33)).toEqual(["baron"]);
  });

  it("leaves the Herald up until Baron spawns if nobody takes it", () => {
    expect(liveObjectives([], 0, 24)).toContain("herald");
    expect(liveObjectives([], 0, 25)).not.toContain("herald");
  });

  it("shows an objective taken before its usual spawn from the minute it's taken", () => {
    const early = [ev(14, "herald")];
    expect(liveObjectives(early, 0, 14)).toContain("herald");
    expect(liveObjectives(early, 1, 14)).not.toContain("herald");
  });
});

describe("champion paths", () => {
  // Two made-up paths for blue mid: a 3-minute game ending in base, and a 6-minute one.
  const short = [100, 100, 200, 200, 0, 0];
  const long = [100, 100, 200, 200, 300, 300, 400, 400, 500, 500, 600, 600];
  const padded = [...short, -1, -1, -1, -1, -1, -1]; // a 3-minute game padded to 6 minutes
  const holed = [100, 100, -1, -1, -1, -1, -1, -1, 0, 0, 0, 0]; // no samples for 3 minutes mid-game
  const withTracks: PositionsFile = { ...pos, tracks: { "blue|mid": [short, padded, holed, long] } };

  it("only uses real games with samples to the simulated game's end, so nobody freezes", () => {
    for (let salt = 0; salt < 20; salt++) {
      expect(rolePosition(withTracks, "blue", "mid", 5, salt, 5)).toEqual({ x: 600, y: 600 });
      expect(rolePosition(withTracks, "blue", "mid", 4, salt, 5)).toEqual({ x: 500, y: 500 });
    }
  });
});
