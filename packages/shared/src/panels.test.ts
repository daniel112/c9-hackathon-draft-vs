import { describe, expect, it } from "vitest";
import { PANEL_CAP, StatsIndex, answersTo, goodPickTabs, goodPicks, newDraft, panelEntries, scoreParts, statPanels, strongestPicks, type DraftState, type Lane, type PanelHelp, type StatsFile } from "./index";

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
    { team: "t2", champ: "aatrox", games: 4, wins: 1, vsGames: 0, vsWins: 0 },
  ],
};
const idx = new StatsIndex(stats, "15.1");

/** A draft with these picks already in each side's lanes (lanes as the hidden best fit would set them). */
function withPicks(blue: Partial<Record<Lane, string>>, red: Partial<Record<Lane, string>> = {}): DraftState {
  const d = newDraft("15.1", "blue", { blue: "t1", red: "t2" });
  d.teams.blue = { bans: [], order: Object.values(blue) as string[], picks: blue };
  d.teams.red = { bans: [], order: Object.values(red) as string[], picks: red };
  d.taken = [...Object.values(blue), ...Object.values(red)] as string[];
  return d;
}
const champsOf = (es: { champ: string }[]) => es.map((e) => e.champ);

describe("goodPicks", () => {
  it("puts the strongest pick first, with a reason on every entry", () => {
    const d = withPicks({ bot: "jinx" }, { top: "gnar" });
    const list = goodPicks(idx, d, "blue");
    expect(list[0]).toMatchObject({ champ: strongestPicks(idx, d, "blue", 1)[0]?.champ, reason: "Strongest pick right now" });
    for (const e of list) expect(e.reason.length).toBeGreaterThan(0);
  });

  it("lists answers to enemy picks, partners and comfort picks without duplicates", () => {
    const d = withPicks({ bot: "jinx" }, { top: "gnar" });
    const list = goodPicks(idx, d, "blue");
    const reasons = Object.fromEntries(list.map((e) => [e.champ, e.reason]));
    // Aatrox is the strongest pick, an answer to Gnar and a comfort pick: listed once.
    expect(champsOf(list).filter((c) => c === "aatrox")).toHaveLength(1);
    expect(reasons.leona).toBe("Fits your team");
    expect(new Set(champsOf(list)).size).toBe(list.length);
  });

  it("says which enemy pick an answer beats", () => {
    // Without Aatrox (the strongest pick and the only answer to Gnar), nothing claims to beat Gnar.
    const d = withPicks({ bot: "jinx" }, { top: "gnar" });
    const list = goodPicks(idx, d, "blue", 6);
    for (const e of list.filter((x) => x.reason.startsWith("Beats"))) expect(e.reason).toBe("Beats Gnar top");
    d.taken = [...d.taken, "aatrox"];
    expect(goodPicks(idx, d, "blue").some((e) => e.reason.startsWith("Beats"))).toBe(false);
  });

  it("never lists taken champions", () => {
    const d = withPicks({ bot: "jinx" }, { top: "gnar" });
    d.taken = [...d.taken, "aatrox", "leona"];
    const list = goodPicks(idx, d, "blue");
    expect(champsOf(list)).not.toContain("aatrox");
    expect(champsOf(list)).not.toContain("leona");
    expect(champsOf(list)).not.toContain("jinx");
  });

  it("stops at the cap", () => {
    expect(goodPicks(idx, withPicks({}), "blue", 1)).toHaveLength(1);
    expect(goodPicks(idx, withPicks({}), "blue").length).toBeLessThanOrEqual(PANEL_CAP);
  });

  it("is short or empty when there is little to suggest", () => {
    // Before any picks: only the strongest pick and comfort picks, no answers or partners.
    const early = goodPicks(idx, withPicks({}), "blue");
    expect(early.length).toBeLessThanOrEqual(2);
    expect(early.every((e) => e.reason === "Strongest pick right now" || e.reason === "Comfort pick")).toBe(true);
    // A full team has nothing left to pick.
    const full = withPicks({ top: "aatrox", jungle: "rare", mid: "ahri", bot: "jinx", support: "leona" });
    expect(goodPicks(idx, full, "blue")).toEqual([]);
  });
});

const EASY: PanelHelp = { suggestions: true, scoutPanels: true, liveScore: true, counters: true };
const NORMAL: PanelHelp = { ...EASY, suggestions: false };
const HARD: PanelHelp = { suggestions: false, scoutPanels: false, liveScore: false, counters: false };
const FRIEND_NO_HELPERS: PanelHelp = { ...EASY, suggestions: false, counters: false };

describe("statPanels", () => {
  it("Easy: all three panels on a pick and on a ban", () => {
    expect(statPanels(EASY, "pick", true)).toEqual(["goodPicks", "struggles", "score"]);
    expect(statPanels(EASY, "ban", true)).toEqual(["bestBans", "comfort", "score"]);
  });
  it("Normal: no Good picks or Best bans", () => {
    expect(statPanels(NORMAL, "pick", true)).toEqual(["struggles", "score"]);
    expect(statPanels(NORMAL, "ban", true)).toEqual(["comfort", "score"]);
  });
  it("Hard: no panels and no score", () => {
    expect(statPanels(HARD, "pick", true)).toEqual([]);
    expect(statPanels(HARD, "ban", true)).toEqual([]);
  });
  it("Friend with draft helpers on matches Easy; with them off only the score stays", () => {
    expect(statPanels(EASY, "pick", true)).toEqual(["goodPicks", "struggles", "score"]);
    expect(statPanels(FRIEND_NO_HELPERS, "pick", true)).toEqual(["score"]);
    expect(statPanels(FRIEND_NO_HELPERS, "ban", false)).toEqual(["score"]);
  });
  it("keeps the other team's panels fixed vs the AI", () => {
    expect(statPanels(EASY, "pick", true, true)).toEqual(["goodPicks", "struggles", "comfort", "score"]);
    expect(statPanels(EASY, "ban", true, true)).toEqual(["bestBans", "struggles", "comfort", "score"]);
    expect(statPanels(NORMAL, "ban", false, true)).toEqual(["strongest", "mostBanned", "score"]);
    expect(statPanels(HARD, "pick", true, true)).toEqual([]);
  });

  it("Solo queue: the Solo queue versions of the middle panel", () => {
    expect(statPanels(EASY, "pick", false)).toEqual(["goodPicks", "strongest", "score"]);
    expect(statPanels(NORMAL, "ban", false)).toEqual(["mostBanned", "score"]);
  });
});

describe("scoreParts", () => {
  it("lists Team history only with pro teams", () => {
    expect(scoreParts(true)).toEqual(["champStrength", "laneMatchups", "synergy", "side", "teamHistory"]);
    expect(scoreParts(false)).not.toContain("teamHistory");
  });
});

describe("panelEntries", () => {
  it("ban turn: Best bans say how much each would help the enemy", () => {
    const list = panelEntries(idx, withPicks({}), "blue", "bestBans");
    expect(list.length).toBeGreaterThan(0);
    for (const e of list) expect(e).toMatchObject({ reason: "", value: expect.stringMatching(/^\+\d/) });
  });
  it("ban turn: the enemy team's comfort picks with its record", () => {
    expect(panelEntries(idx, withPicks({}), "blue", "comfort")).toEqual([{ champ: "aatrox", reason: "record on it", value: "1–3", tone: "even" }]);
  });
  it("leaves out taken champions", () => {
    const d = withPicks({}, { top: "aatrox" });
    expect(panelEntries(idx, d, "blue", "comfort")).toEqual([]);
    expect(champsOf(panelEntries(idx, d, "blue", "strongest"))).not.toContain("aatrox");
  });
  it("Solo queue versions work without teams", () => {
    const d = newDraft("15.1", "blue");
    expect(panelEntries(idx, d, "blue", "strongest").every((e) => e.reason === "Win rate this season")).toBe(true);
    expect(panelEntries(idx, d, "blue", "struggles")).toEqual([]);
  });
});

describe("answersTo", () => {
  it("answers enemy picks only in lanes this side still has open", () => {
    // Aatrox beats Gnar top.
    expect(answersTo(idx, withPicks({ bot: "jinx" }, { top: "gnar" }), "blue").map((g) => g.enemy)).toEqual(["gnar"]);
    // Jayce flexes top or mid, so top is still open: Gnar is still answered.
    expect(answersTo(idx, withPicks({ top: "jayce" }, { top: "gnar" }), "blue").map((g) => g.enemy)).toEqual(["gnar"]);
    // With Ahri (mid only) too, Jayce has to play top: an answer to Gnar top is no use.
    expect(answersTo(idx, withPicks({ top: "jayce", mid: "ahri" }, { top: "gnar" }), "blue")).toEqual([]);
  });

  it("counts solo queue lane games at half weight", () => {
    // Solo queue (made up): Jayce beat Gnar top 16 times in 20; pro has no Jayce vs Gnar games.
    const soloq: StatsFile = {
      ...stats,
      champLane: [{ champ: "jayce", patch: "15.1", lane: "top", games: 40, wins: 20 }],
      laneMatchups: [{ lane: "top", a: "gnar", b: "jayce", patch: "15.1", games: 20, aWins: 4 }],
      synergy: [],
    };
    const blended = new StatsIndex(stats, "15.1").withSoloq(soloq);
    // 20 solo queue games count as 10: (8 + 15) / (10 + 30).
    expect(blended.laneMatchup("top", "jayce", "gnar")).toEqual({ wr: 23 / 40, games: 10 });
    expect(blended.counterRoleGames("jayce", "top")).toBe(40);
    // Applying it twice doesn't double count; the pro-only index is untouched.
    expect(blended.withSoloq(soloq).laneMatchup("top", "jayce", "gnar").games).toBe(10);
    expect(idx.laneMatchup("top", "jayce", "gnar").games).toBe(0);
    // The draft score's lane part follows the blended numbers.
    expect(blended.roleGames("jayce", "top")).toBe(20);
    const answers = answersTo(blended, withPicks({ bot: "jinx" }, { top: "gnar" }), "blue", 3)[0]!.answers.map((a) => a.champ);
    expect(answers).toEqual(["aatrox", "jayce"]);
  });
});

describe("solo queue fills in for champions pros barely play", () => {
  // Made up: Yone has no pro games at all, 60 solo queue games mid (36 wins); Jayce has solo queue games too.
  const soloq: StatsFile = {
    ...stats,
    champions: [...stats.champions, { id: "riot-777", name: "Yone" }],
    champLane: [
      { champ: "riot-777", patch: "16.24", lane: "mid", games: 60, wins: 36 },
      { champ: "riot-777", patch: "16.24", lane: "top", games: 2, wins: 1 },
      { champ: "jayce", patch: "16.24", lane: "top", games: 400, wins: 300 },
    ],
    laneMatchups: [],
    synergy: [],
  };
  const blended = new StatsIndex(stats, "15.1").withSoloq(soloq);

  it("lists every champion with solo queue games, after the pro ones", () => {
    expect(idx.pool()).not.toContain("riot-777");
    const pool = blended.pool();
    expect(pool).toContain("riot-777");
    expect(pool.at(-1)).toBe("riot-777");
    expect([...pool.slice(0, -1)].sort()).toEqual([...idx.pool()].sort());
    expect(blended.name("riot-777")).toBe("Yone");
    expect(blended.fewProGames("riot-777")).toBe(true);
    expect(blended.fewProGames("jayce")).toBe(false);
  });

  it("counts a solo queue champion the pro file has under another id as the pro one", () => {
    const named: StatsFile = {
      ...soloq,
      champions: [...stats.champions, { id: "riot-150", name: "Gnar" }],
      champLane: [{ champ: "riot-150", patch: "16.24", lane: "top", games: 20, wins: 10 }],
      laneMatchups: [{ lane: "top", a: "jayce", b: "riot-150", patch: "16.24", games: 10, aWins: 7 }],
    };
    const b = new StatsIndex(stats, "15.1").withSoloq(named);
    expect(b.pool()).not.toContain("riot-150");
    expect(b.soloqGames("gnar", "top")).toBe(10);
    // Jayce won 7 of 10 against it: Gnar's side of the pair has 3 wins, at half weight.
    expect(b.laneMatchup("top", "gnar", "jayce").games).toBe(idx.laneMatchup("top", "gnar", "jayce").games + 5);
  });

  it("takes roles from solo queue only when pro games are few", () => {
    // 60 games count as 30, so Yone plays mid (and 2 games are too few to make top a role).
    expect(blended.roleGames("riot-777", "mid")).toBe(30);
    expect(blended.mainRole("riot-777")?.lane).toBe("mid");
    // Jayce has enough pro games: his roles stay pro-only.
    expect(blended.roleGames("jayce", "top")).toBe(idx.roleGames("jayce", "top"));
  });

  it("uses the solo queue win rate, at half weight, where 50% used to be", () => {
    // No pro games: the solo queue rate pulled toward 50%: 31 games count as (18.5 + 50) / (31 + 100).
    expect(blended.winRate("riot-777")).toBeCloseTo((18.5 + 50) / 131, 6);
    expect(idx.winRate("riot-777")).toBe(0.5);
    // Pro numbers still lead: Jayce's 75% in solo queue moves him only a little.
    const pro = idx.winRate("jayce", "top");
    expect(blended.winRate("jayce", "top")).toBeGreaterThan(pro);
    expect(blended.winRate("jayce", "top") - pro).toBeLessThan(0.1);
  });
});

describe("goodPickTabs", () => {
  it("leaves out champions for roles this side has already filled, flex picks counted (Best and Synergy too)", () => {
    // Made up: Nami is a support who does well with Jinx; Poppy plays support or jungle.
    const flex: StatsFile = {
      ...stats,
      champions: [...stats.champions, { id: "nami", name: "Nami" }, { id: "poppy", name: "Poppy" }],
      champLane: [
        ...stats.champLane,
        { champ: "nami", patch: "15.1", lane: "support", games: 30, wins: 18 },
        { champ: "poppy", patch: "15.1", lane: "support", games: 20, wins: 10 },
        { champ: "poppy", patch: "15.1", lane: "jungle", games: 20, wins: 10 },
      ],
      synergy: [...stats.synergy, { a: "jinx", b: "nami", patch: "15.1", games: 10, wins: 8 }],
    };
    const fidx = new StatsIndex(flex, "15.1");
    const synergyOf = (d: DraftState) => champsOf(goodPickTabs(fidx, d, "blue").find((t) => t.tab === "synergy")!.entries);
    expect(synergyOf(withPicks({ bot: "jinx" }))).toContain("nami");
    // Leona (support only) fills support: Nami is no use, on any tab.
    for (const t of goodPickTabs(fidx, withPicks({ bot: "jinx", support: "leona" }), "blue")) expect(champsOf(t.entries)).not.toContain("nami");
    // Poppy can move to jungle, so support is still open for Nami.
    expect(synergyOf(withPicks({ bot: "jinx", support: "poppy" }))).toContain("nami");
  });

  it("Counters answers every enemy pick in a lane still open, not just the latest, and isn't cut to the cap", () => {
    // Made up: two champions per lane that each beat the enemy's pick there 9 times in 10.
    const extra = [
      ["m1", "mid", "ahri"], ["m2", "mid", "ahri"], ["b1", "bot", "jinx"], ["b2", "bot", "jinx"], ["s1", "support", "leona"], ["s2", "support", "leona"],
    ] as const;
    const many: StatsFile = {
      ...stats,
      champions: [...stats.champions, ...extra.map(([id]) => ({ id, name: id.toUpperCase() }))],
      champLane: [...stats.champLane, ...extra.map(([champ, lane]) => ({ champ, patch: "15.1", lane, games: 20, wins: 10 }))],
      laneMatchups: [
        ...stats.laneMatchups,
        { lane: "top", a: "gnar", b: "jayce", patch: "15.1", games: 10, aWins: 1 },
        ...extra.map(([champ, lane, foe]) => (champ < foe ? { lane, a: champ, b: foe, patch: "15.1", games: 10, aWins: 9 } : { lane, a: foe, b: champ, patch: "15.1", games: 10, aWins: 1 })),
      ],
    };
    const midx = new StatsIndex(many, "15.1");
    const counters = (d: DraftState) => goodPickTabs(midx, d, "blue").find((t) => t.tab === "counters")!.entries;
    const all = counters(withPicks({}, { top: "gnar", mid: "ahri", bot: "jinx", support: "leona" }));
    expect(champsOf(all).sort()).toEqual(["aatrox", "b1", "b2", "jayce", "m1", "m2", "s1", "s2"]);
    expect(all.length).toBeGreaterThan(PANEL_CAP);
    // Their latest pick comes first.
    expect(all[0]?.reason).toBe("vs Leona support");
    // A lane this side has filled drops out.
    expect(champsOf(counters(withPicks({ mid: "m1" }, { top: "gnar", mid: "ahri", bot: "jinx", support: "leona" })))).not.toContain("m2");
  });

  it("splits Good picks into Best, Counters, Synergy and Comfort, with a reason only on Counters", () => {
    const tabs = goodPickTabs(idx, withPicks({ bot: "jinx" }, { top: "gnar" }), "blue");
    expect(tabs.map((t) => t.label)).toEqual(["Best", "Counters", "Synergy", "Comfort"]);
    const by = Object.fromEntries(tabs.map((t) => [t.tab, t.entries]));
    expect(by.counters?.[0]).toMatchObject({ champ: "aatrox", reason: "vs Gnar top" });
    expect(champsOf(by.synergy ?? [])).toContain("leona");
    expect(champsOf(by.comfort ?? [])).toEqual(["aatrox"]);
    for (const t of tabs) {
      if (t.tab !== "counters") for (const e of t.entries) expect(e.reason).toBe("");
      expect(champsOf(t.entries)).not.toContain("jinx");
      if (t.tab !== "counters") expect(t.entries.length).toBeLessThanOrEqual(PANEL_CAP);
    }
  });

  it("has no Comfort tab without a pro team, and nothing once five are picked", () => {
    const d = withPicks({ bot: "jinx" }, { top: "gnar" });
    d.teamIds = undefined;
    expect(goodPickTabs(idx, d, "blue").map((t) => t.tab)).toEqual(["strongest", "counters", "synergy"]);
    expect(goodPickTabs(idx, withPicks({ top: "aatrox", jungle: "rare", mid: "ahri", bot: "jinx", support: "leona" }), "blue")).toEqual([]);
  });
});
