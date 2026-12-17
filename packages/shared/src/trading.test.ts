import { describe, expect, it } from "vitest";
import {
  DRAFT_ORDER,
  LANES,
  StatsIndex,
  TRADE_PHASE_SECONDS,
  aiTrade,
  autoLanes,
  currentStep,
  pickChampion,
  recommendBans,
  pickLikelihood,
  BAN_PRESENCE_FULL,
  aiMove,
  createRng,
  openRoleShare,
  comfortPicks,
  strugglesAgainst,
  scoreDraft,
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
  it("60 seconds, trades open until the clock runs out", () => {
    expect(TRADE_PHASE_SECONDS).toBe(60);
    expect(tradesOpen(20)).toBe(true);
    expect(tradesOpen(1)).toBe(true);
    expect(tradesOpen(0)).toBe(false);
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

describe("main role", () => {
  it("is the lane a champion is most played in", () => {
    expect(idx.mainRole("c2")).toEqual({ lane: "mid", share: 1 });
    expect(idx.mainRole("nobody")).toBeUndefined();
  });
});

describe("pro team history", () => {
  const withTeams = new StatsIndex(
    {
      ...fixture,
      teams: [{ id: "T", name: "Team T", games: 20, wins: 14 }],
      // Team T: 10-0 on c0 (comfort pick), 8-2 when the enemy plays c5.
      teamChamps: [
        { team: "T", champ: "c0", games: 10, wins: 10, vsGames: 0, vsWins: 0 },
        { team: "T", champ: "c5", games: 0, wins: 0, vsGames: 10, vsWins: 8 },
      ],
    },
    "15.1",
  );

  it("comfort picks and good records against enemy picks raise the team's score", () => {
    expect(withTeams.teamWinRate("T", "c0", "top")).toBeGreaterThan(withTeams.winRate("c0", "top"));
    expect(withTeams.teamWinRate("T", "c1", "jungle")).toBeCloseTo(withTeams.winRate("c1", "jungle"));
    expect(withTeams.teamVsRate("T", "c5")).toBeCloseTo((8 + 10) / 30);

    const d = finished();
    const blueTop = { ...d, teams: { ...d.teams, blue: { ...d.teams.blue, picks: { ...d.teams.blue.picks, top: "c0" } } } };
    const plain = scoreDraft(withTeams, blueTop);
    const team = scoreDraft(withTeams, { ...blueTop, teamIds: { blue: "T" } });
    expect(plain.blue.teamHistory).toBe(0);
    expect(team.blue.teamHistory).toBeGreaterThan(0);
    expect(team.blue.champStrength).toBeGreaterThan(plain.blue.champStrength);
    expect(team.blue.total).toBeGreaterThan(plain.blue.total);
    expect(team.red.total).toBe(plain.red.total);
  });
});

describe("ban recommendations", () => {
  it("recommends banning what the enemy team is best at", () => {
    // Team E (red) is 12-0 on c3; everything else is equal in general.
    const withTeams = new StatsIndex(
      {
        ...fixture,
        teams: [{ id: "E", name: "Enemy", games: 20, wins: 12 }],
        teamChamps: [{ team: "E", champ: "c3", games: 12, wins: 12, vsGames: 0, vsWins: 0 }],
      },
      "15.1",
    );
    const d = { ...newDraft("15.1", "blue", { red: "E" }) };
    const recs = recommendBans(withTeams, d, "blue", 3);
    expect(recs[0]?.champ).toBe("c3");
    expect(recs[0]!.threat).toBeGreaterThan(0);
    // Without the enemy team, c3 has no special threat.
    const plain = recommendBans(withTeams, newDraft("15.1", "blue"), "blue", 3);
    expect(plain.some((r) => r.champ === "c3" && r.threat > recs[0]!.threat)).toBe(false);
    // Banned/picked champions are never recommended.
    expect(recommendBans(withTeams, { ...d, taken: ["c3"] }, "blue").some((r) => r.champ === "c3")).toBe(false);
  });

  it("weights each ban by how likely the enemy is to pick it", () => {
    const withTeams = new StatsIndex(
      {
        ...fixture,
        teams: [{ id: "E", name: "Enemy", games: 20, wins: 12 }],
        teamChamps: [
          { team: "E", champ: "c3", games: 12, wins: 12, vsGames: 0, vsWins: 0 },
          { team: "E", champ: "c4", games: 1, wins: 1, vsGames: 0, vsWins: 0 },
        ],
      },
      "15.1",
    );
    const d = newDraft("15.1", "blue", { red: "E" });
    const meta = (c: string) => Math.min(1, (withTeams.pickRate(c) + withTeams.banRate(c)) / BAN_PRESENCE_FULL);
    // Their own champions count fully from five games, 0.6 after one (unless pros play it more than that).
    expect(pickLikelihood(withTeams, d, "red", "c3")).toBe(1);
    expect(pickLikelihood(withTeams, d, "red", "c4")).toBeCloseTo(Math.max(0.6, meta("c4")), 9);
    // Never played: by pro presence alone, and so without a team.
    const never = withTeams.pool().find((c) => withTeams.teamRecord("E", c).games === 0)!;
    expect(pickLikelihood(withTeams, d, "red", never)).toBeCloseTo(meta(never), 9);
    expect(pickLikelihood(withTeams, newDraft("15.1", "blue"), "red", "c3")).toBeCloseTo(meta("c3"), 9);
  });
});

describe("scouting panels", () => {
  const withTeams = new StatsIndex(
    {
      ...fixture,
      teams: [{ id: "T", name: "Team T", games: 30, wins: 15 }],
      teamChamps: [
        { team: "T", champ: "c1", games: 10, wins: 8, vsGames: 0, vsWins: 0 },
        { team: "T", champ: "c2", games: 4, wins: 1, vsGames: 0, vsWins: 0 },
        { team: "T", champ: "c7", games: 0, wins: 0, vsGames: 6, vsWins: 1 },
        { team: "T", champ: "c8", games: 0, wins: 0, vsGames: 2, vsWins: 0 },
      ],
    },
    "15.1",
  );
  it("comfort picks: most played first, marks taken", () => {
    const d = { ...newDraft("15.1", "blue"), taken: ["c2"] };
    expect(comfortPicks(withTeams, d, "T").map((r) => [r.champ, r.label, r.taken])).toEqual([
      ["c1", "8–2", false],
      ["c2", "1–3", true],
    ]);
  });
  it("struggles against: losing records with at least 3 games", () => {
    expect(strugglesAgainst(withTeams, newDraft("15.1", "blue"), "T").map((r) => [r.champ, r.label])).toEqual([["c7", "1–5"]]);
  });
});

describe("role-aware bans", () => {
  // c8 (bot) and c9 (support) are the most-banned champions; c5 (top) is next.
  const idxBans = new StatsIndex(
    {
      ...fixture,
      draft: [
        { champ: "c8", patch: "15.1", bans: 90, firstPicks: 0 },
        { champ: "c9", patch: "15.1", bans: 85, firstPicks: 0 },
        { champ: "c5", patch: "15.1", bans: 30, firstPicks: 0 },
      ],
    },
    "15.1",
  );
  // Ban phase 2, blue to ban (step 13). Red has already picked its bot (c3) and support (c4).
  const d: DraftState = {
    ...newDraft("15.1", "blue"),
    step: 13,
    teams: {
      blue: { bans: ["c0", "c1", "c2"], order: ["c6", "c7"], picks: { jungle: "c6", bot: "c7" } },
      red: { bans: ["x1", "x2", "x3", "x4"], order: ["c3", "c4"], picks: { bot: "c3", support: "c4" } },
    },
    taken: ["c0", "c1", "c2", "c3", "c4", "c6", "c7", "x1", "x2", "x3", "x4"],
  };

  it("open-role share: 0 when all of a champion's roles are filled, 1 when open", () => {
    expect(openRoleShare(idxBans, "c8", ["top", "jungle", "mid"])).toBe(0);
    expect(openRoleShare(idxBans, "c5", ["top", "jungle", "mid"])).toBe(1);
  });

  it("the AI doesn't ban champions for roles the enemy has already filled", () => {
    for (const level of ["easy", "normal", "hard"] as const)
      for (let seed = 1; seed <= 15; seed++) {
        const m = aiMove(idxBans, d, level, createRng(seed));
        expect(["c8", "c9"]).not.toContain(m.champ);
      }
    expect(aiMove(idxBans, d, "normal", createRng(1)).champ).toBe("c5");
  });

  it("ban suggestions skip filled roles too", () => {
    expect(recommendBans(idxBans, d, "blue", 5).map((b) => b.champ)).not.toEqual(expect.arrayContaining(["c8"]));
    expect(recommendBans(idxBans, d, "blue", 5).map((b) => b.champ)).not.toEqual(expect.arrayContaining(["c9"]));
  });
});
