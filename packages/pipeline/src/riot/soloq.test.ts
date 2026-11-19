import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { StatsIndex } from "@draft-vs/shared";
import { buildSoloqStats } from "../build-soloq-stats";
import { ChampionMapper } from "./champions";
import { parseRateLimit, RateLimiter, RiotClient, RiotKeyError, type FetchLike } from "./client";
import { crawl, CrawlStore, resolveTier } from "./crawl";
import { patchOf, slimMatch, type RiotMatch } from "./match";
import { regionalRoute, resolvePlatform } from "./regions";

// ---------- made-up fixtures (no real Riot data) ----------

const POS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
function fakeMatch(id: string, opts: Partial<RiotMatch["info"]> = {}, blueWins = true): RiotMatch {
  const participants = [100, 200].flatMap((teamId, t) =>
    POS.map((pos, i) => ({
      championId: 1 + t * 5 + i,
      championName: `Champ${1 + t * 5 + i}`,
      teamId,
      teamPosition: pos,
      win: teamId === 100 ? blueWins : !blueWins,
    })),
  );
  return {
    metadata: { matchId: id },
    info: {
      queueId: 420,
      gameVersion: "16.17.701.1234",
      gameDuration: 1800,
      gameCreation: 1_700_000_000_000,
      participants,
      teams: [
        { teamId: 100, win: blueWins, bans: [{ championId: 50, pickTurn: 1 }, { championId: -1, pickTurn: 2 }] },
        { teamId: 200, win: !blueWins, bans: [{ championId: 50, pickTurn: 6 }, { championId: 51, pickTurn: 7 }] },
      ],
      ...opts,
    },
  };
}

const res = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
  status,
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const instantLimiter = () => new RateLimiter([{ limit: 1e9, seconds: 1 }], Date.now, async () => {});

// ---------- tests ----------

describe("regions and tiers", () => {
  it("defaults and aliases", () => {
    expect(resolvePlatform("na")).toBe("na1");
    expect(resolvePlatform("EUW")).toBe("euw1");
    expect(resolvePlatform("kr")).toBe("kr");
    expect(regionalRoute("na1")).toBe("americas");
    expect(regionalRoute("oc1")).toBe("sea");
    expect(() => resolvePlatform("mars")).toThrow(/Unknown region/);
  });
  it("only allows Diamond and above", () => {
    expect(resolveTier("gm")).toBe("GRANDMASTER");
    expect(resolveTier("Diamond")).toBe("DIAMOND");
    expect(() => resolveTier("emerald")).toThrow();
  });
});

describe("match slimming", () => {
  it("keeps ranked solo games in lane order", () => {
    const r = slimMatch(fakeMatch("NA1_1"), "MASTER");
    if (!("match" in r)) throw new Error(r.skip);
    expect(r.match.patch).toBe("16.17");
    expect(r.match.teams[0].champs).toEqual(["1", "2", "3", "4", "5"]);
    expect(r.match.winner).toBe("100");
    expect(r.match.bans.sort()).toEqual(["50", "51"]);
  });
  it("skips other queues, remakes and missing positions", () => {
    expect(slimMatch(fakeMatch("x", { queueId: 440 }), "DIAMOND")).toEqual({ skip: "not ranked solo" });
    expect(slimMatch(fakeMatch("x", { gameDuration: 200 }), "DIAMOND")).toEqual({ skip: "remake" });
    const m = fakeMatch("x");
    m.info.participants[0]!.teamPosition = "";
    expect(slimMatch(m, "DIAMOND")).toEqual({ skip: "positions missing" });
  });
  it("parses patches like GRID", () => {
    expect(patchOf("15.9.123.4")).toBe("15.9");
    expect(patchOf("16.10.1")).toBe("16.10");
  });
});

describe("rate limiting", () => {
  it("parses the app limit header", () => {
    expect(parseRateLimit("20:1,100:120")).toEqual([
      { limit: 20, seconds: 1 },
      { limit: 100, seconds: 120 },
    ]);
  });
  it("waits when a window is full", async () => {
    let t = 0;
    const slept: number[] = [];
    const l = new RateLimiter([{ limit: 10, seconds: 1 }], () => t, async (ms) => {
      slept.push(ms);
      t += ms;
    });
    for (let i = 0; i < 9; i++) await l.take(); // 90% of 10
    expect(slept).toEqual([]);
    await l.take();
    expect(slept.length).toBe(1);
    expect(t).toBeGreaterThanOrEqual(1000);
  });
  it("retries 429 using Retry-After and reports bad keys", async () => {
    const calls: string[] = [];
    let first = true;
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      if (first) {
        first = false;
        return res(429, {}, { "retry-after": "3", "x-rate-limit-type": "application" });
      }
      return res(200, ["ok"]);
    };
    const c = new RiotClient("k", fetchImpl, instantLimiter(), () => {});
    expect(await c.get("na1", "/x")).toEqual(["ok"]);
    expect(calls.length).toBe(2);

    const bad = new RiotClient("k", async () => res(403, {}), instantLimiter(), () => {});
    await expect(bad.get("na1", "/x")).rejects.toBeInstanceOf(RiotKeyError);
    expect(() => new RiotClient("")).toThrow(RiotKeyError);
  });
});

describe("crawl end to end (fake API)", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("collects Diamond+ players, saves matches once, resumes", async () => {
    dir = mkdtempSync(join(tmpdir(), "soloq-"));
    const urls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      urls.push(url);
      const u = new URL(url);
      if (u.pathname.includes("challengerleagues")) return res(200, { entries: [{ puuid: "p1" }, { puuid: "p2" }] });
      if (u.pathname.includes("leagues/by-queue")) return res(200, { entries: [{ puuid: "p3" }] });
      if (u.pathname.includes("/entries/")) return res(200, u.searchParams.get("page") === "1" ? [{ puuid: "p4" }] : []);
      if (u.pathname.endsWith("/ids")) return res(200, ["NA1_1", "NA1_2", "NA1_3"]);
      const id = u.pathname.split("/").pop()!;
      return res(200, id === "NA1_3" ? fakeMatch(id, { queueId: 450 }) : fakeMatch(id, {}, id === "NA1_1"));
    };
    const client = new RiotClient("k", fetchImpl, instantLimiter(), () => {});
    const opts = { platform: "na1" as const, minTier: "DIAMOND" as const, maxMatches: 10, perPlayer: 20, days: 14, diamondPages: 2, seed: 1 };

    const s = await crawl(client, new CrawlStore(dir), opts, () => {});
    expect(s.saved).toBe(2);
    expect(s.skipped).toBe(1);
    expect(s.playersVisited).toBe(4);
    expect(urls.every((u) => u.startsWith("https://na1.") || u.startsWith("https://americas."))).toBe(true);
    expect(urls.filter((u) => u.includes("/ids")).every((u) => u.includes("queue=420") && u.includes("type=ranked"))).toBe(true);
    expect(urls.some((u) => /EMERALD|PLATINUM/.test(u))).toBe(false);

    // Rerun: nothing new is downloaded.
    urls.length = 0;
    const again = await crawl(client, new CrawlStore(dir), opts, () => {});
    expect(again.saved).toBe(0);
    expect(urls.filter((u) => /matches\/NA1_/.test(u))).toEqual([]);
    expect(readFileSync(join(dir, "matches.jsonl"), "utf8").trim().split("\n").length).toBe(2);
  });

  it("min tier master never lists Diamond", async () => {
    dir = mkdtempSync(join(tmpdir(), "soloq-"));
    const urls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      urls.push(url);
      return url.includes("leagues/by-queue") ? res(200, { entries: [] }) : res(200, []);
    };
    const client = new RiotClient("k", fetchImpl, instantLimiter(), () => {});
    await crawl(client, new CrawlStore(dir), { platform: "na1", minTier: "MASTER", maxMatches: 5, perPlayer: 5, days: 7, diamondPages: 1, seed: 1 }, () => {});
    expect(urls.some((u) => u.includes("DIAMOND"))).toBe(false);
  });
});

describe("soloq stats", () => {
  it("maps champions to GRID ids and produces a usable StatsFile", () => {
    const grid = new Map([["champ1", { id: "grid-1", name: "Champ1" }]]);
    const mapper = new ChampionMapper(grid, { version: "t", names: { "1": "Champ 1", "2": "Champ2" } });
    const matches = ["a", "b", "c"].map((id, i) => {
      const r = slimMatch(fakeMatch(id, {}, i !== 2), "DIAMOND");
      if (!("match" in r)) throw new Error(r.skip);
      return r.match;
    });
    const stats = buildSoloqStats(matches, mapper, { platform: "na1" });
    expect(stats.source).toBe("soloq");
    expect(stats.totalGames).toBe(3);
    expect(stats.champions.find((c) => c.id === "grid-1")?.name).toBe("Champ1");
    expect(stats.champions.some((c) => c.id === "riot-2")).toBe(true);
    expect(stats.sides.blue).toEqual({ games: 3, wins: 2 });
    expect(stats.draft.find((d) => d.champ === "riot-50")?.bans).toBe(3);

    const idx = new StatsIndex(stats, "16.17");
    expect(idx.roleGames("grid-1", "top")).toBe(3);
    expect(idx.winRate("grid-1", "top")).toBeGreaterThan(0.5);
  });
});
