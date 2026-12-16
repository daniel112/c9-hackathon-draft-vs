import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StatsFile } from "@draft-vs/shared";
import { assertOnlySoloq, stageSoloq, type SoloqManifest } from "./publish-soloq";

// Made-up stats files; only the shape matters.
const stats = (over: Partial<StatsFile>): StatsFile => ({
  version: 1,
  source: "soloq",
  sourceInfo: { platform: "na1", from: "2026-11-05", to: "2026-11-19" },
  generatedAt: "2026-11-19T15:35:00.000Z",
  patches: ["16.22", "16.23"],
  gamesByPatch: { "16.22": 2, "16.23": 1 },
  totalGames: 3,
  sides: { blue: { games: 3, wins: 2 }, red: { games: 3, wins: 1 } },
  champions: [],
  champLane: [],
  laneMatchups: [],
  synergy: [],
  draft: [],
  ...over,
});

let dir: string;
let out: string;
const write = (name: string, s: StatsFile) => {
  const f = join(dir, name);
  writeFileSync(f, JSON.stringify(s));
  return f;
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "publish-"));
  out = join(dir, "publish");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("publish-soloq", () => {
  it("stages a versioned file and a manifest, keeping other regions", () => {
    stageSoloq("euw1", write("euw.json", stats({ generatedAt: "2026-11-18T10:00:00.000Z" })), out);
    const m: SoloqManifest = stageSoloq("na1", write("na.json", stats({})), out);
    expect(m.regions.na1).toMatchObject({ file: "stats-soloq-na1-20261119153500.json", games: 3, from: "2026-11-05" });
    expect(m.regions.euw1?.file).toBe("stats-soloq-euw1-20261118100000.json");
    expect(readdirSync(join(out, "soloq")).sort()).toEqual([
      "manifest.json",
      "stats-soloq-euw1-20261118100000.json",
      "stats-soloq-na1-20261119153500.json",
    ]);
  });

  it("replaces the old version of a region", () => {
    stageSoloq("na1", write("a.json", stats({ generatedAt: "2026-11-10T00:00:00.000Z" })), out);
    stageSoloq("na1", write("b.json", stats({})), out);
    expect(readdirSync(join(out, "soloq")).filter((f) => f.startsWith("stats-"))).toEqual(["stats-soloq-na1-20261119153500.json"]);
    expect(JSON.parse(readFileSync(join(out, "soloq/manifest.json"), "utf8")).regions.na1.file).toBe(
      "stats-soloq-na1-20261119153500.json",
    );
  });

  it("refuses GRID stats and team data", () => {
    expect(() => stageSoloq("na1", write("grid.json", stats({ source: "grid" })), out)).toThrow(/not solo queue/);
    expect(() => stageSoloq("na1", write("old.json", stats({ source: undefined })), out)).toThrow(/not solo queue/);
    expect(() => stageSoloq("na1", write("t.json", stats({ teams: [] })), out)).toThrow(/team data/);
  });

  it("refuses to publish a folder with anything else in it", () => {
    stageSoloq("na1", write("na.json", stats({})), out);
    writeFileSync(join(out, "stats.json"), "{}");
    expect(() => assertOnlySoloq(out)).toThrow(/stats\.json/);
    rmSync(join(out, "stats.json"));
    mkdirSync(join(out, "icons"));
    expect(() => assertOnlySoloq(out)).toThrow(/icons\//);
    rmSync(join(out, "icons"), { recursive: true });
    writeFileSync(join(out, "soloq", "matches.jsonl"), "");
    expect(() => assertOnlySoloq(out)).toThrow(/matches\.jsonl/);
  });
});
