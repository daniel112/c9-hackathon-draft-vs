import { describe, expect, it } from "vitest";
import { DRAFT_ORDER, LANES, StatsIndex, newDraft, type DraftState, type StatsFile } from "@draft-vs/shared";
import { banAdvice, pickAdvice, playersToPick, type PoolPlayer } from "./clashAdvice";

// Made-up stats: champion cN plays lane N % 5.
const champs = Array.from({ length: 15 }, (_, i) => ({ id: `c${i}`, name: `Champ ${i}` }));
const stats: StatsFile = {
  version: 1,
  generatedAt: "test",
  patches: ["15.1"],
  gamesByPatch: { "15.1": 100 },
  totalGames: 100,
  sides: { blue: { games: 100, wins: 50 }, red: { games: 100, wins: 50 } },
  champions: champs,
  champLane: champs.map((c, i) => ({ champ: c.id, patch: "15.1", lane: LANES[i % 5]!, games: 40, wins: 20 })),
  laneMatchups: [],
  synergy: [],
  draft: [],
};
const idx = new StatsIndex(stats, "15.1");
const pc = (champ: string, games: number, wins: number, mastery: number) => ({ champ, name: champ, games, wins, mastery });

const mine: PoolPlayer[] = [
  { riotId: "me#top", role: "top", champs: [pc("c0", 6, 5, 300000), pc("c5", 1, 0, 50000)] },
  { riotId: "me#mid", role: "mid", champs: [pc("c2", 4, 3, 100000)] },
];
const enemy: PoolPlayer[] = [
  { riotId: "them#bot", role: "bot", champs: [pc("c3", 8, 7, 400000), pc("c8", 2, 1, 90000)] },
  { riotId: "them#jg", role: "jungle", champs: [pc("c1", 5, 4, 200000)] },
];

describe("clash live draft advice", () => {
  it("recommends each remaining player's comfort pick first", () => {
    const d = newDraft("15.1", "blue");
    const adv = pickAdvice(idx, d, "blue", mine);
    expect(adv.map((g) => g.player.riotId)).toEqual(["me#top", "me#mid"]);
    expect(adv[0]!.options[0]!.champ).toBe("c0");
    expect(adv[1]!.options[0]!.champ).toBe("c2");
  });

  it("drops players whose role is filled and champions that are taken", () => {
    const d: DraftState = {
      ...newDraft("15.1", "blue"),
      step: DRAFT_ORDER.findIndex((s) => s.type === "pick") + 1,
      teams: { blue: { bans: [], order: ["c10"], picks: { top: "c10" } }, red: { bans: [], order: [], picks: {} } },
      taken: ["c10", "c2"],
    };
    expect(playersToPick(d, "blue", mine).map((p) => p.riotId)).toEqual(["me#mid"]);
    expect(pickAdvice(idx, d, "blue", mine)[0]!.options.map((o) => o.champ)).not.toContain("c2");
  });

  it("bans the enemy's best comfort picks, skipping roles they've filled", () => {
    const d = newDraft("15.1", "blue");
    expect(banAdvice(idx, d, "blue", enemy)[0]!.champ).toBe("c3");
    const botFilled: DraftState = {
      ...d,
      teams: { ...d.teams, red: { bans: [], order: ["c13"], picks: { bot: "c13" } } },
      taken: ["c13"],
    };
    const bans = banAdvice(idx, botFilled, "blue", enemy).map((b) => b.champ);
    expect(bans).not.toContain("c3");
    expect(bans[0]).toBe("c1");
  });
});
