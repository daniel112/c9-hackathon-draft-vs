import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateNames, fetchTeamLogos } from "./team-logos";

describe("team logos", () => {
  it("drops sponsor words to find the Leaguepedia team", () => {
    expect(candidateNames("Cloud9 Kia")).toEqual(["Cloud9 Kia", "Cloud9"]);
    expect(candidateNames("Team Liquid Alienware")).toEqual(["Team Liquid Alienware", "Team Liquid"]);
    expect(candidateNames("Gen.G Esports")).toEqual(["Gen.G Esports", "Gen.G"]);
    expect(candidateNames("T1")).toEqual(["T1"]);
  });

  it("resolves redirects, downloads by team id, falls back to the usual file name, keeps existing files (fake API)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "logos-"));
    try {
      writeFileSync(join(dir, "keep.png"), "mine");
      // Made-up responses shaped like Leaguepedia's Cargo/MediaWiki API.
      const fetchJson = async (p: Record<string, string>) => {
        if (p.tables === "TeamRedirects")
          return { cargoquery: [{ title: { AllName: "cloud9", Team: "Cloud9" } }, { title: { AllName: "Old Name", Team: "New Team" } }, { title: { AllName: "Gone", Team: "Gone Team" } }] };
        if (p.tables === "Teams")
          return { cargoquery: [{ title: { Name: "Cloud9", Image: "Cloud9logo.png" } }, { title: { Name: "new team", Image: "" } }, { title: { Name: "Gone Team", Image: "" } }] };
        // The wiki has no "Gone Teamlogo square.png" file.
        if (p.titles === "File:Gone Teamlogo square.png") return { query: { pages: { "-1": { missing: "" } } } };
        return { query: { pages: { "1": { imageinfo: [{ thumburl: `https://img.test/${p.titles}` }] } } } };
      };
      const fetched: string[] = [];
      const fetchBytes = async (url: string) => {
        fetched.push(url);
        return new Uint8Array([7]);
      };
      const s = await fetchTeamLogos({
        teams: [
          { id: "c9", name: "Cloud9 Kia", games: 1, wins: 1 },
          { id: "old", name: "Old Name", games: 1, wins: 0 },
          { id: "nobody", name: "Nobody", games: 1, wins: 0 },
          { id: "gone", name: "Gone", games: 1, wins: 0 },
          { id: "keep", name: "Kept", games: 1, wins: 0 },
        ],
        dir,
        fetchJson,
        fetchBytes,
      });
      // "New Team" has an empty Image field, so the usual "{page}logo square.png" file is used.
      expect(s.downloaded).toEqual([
        { team: "Cloud9 Kia", page: "Cloud9" },
        { team: "Old Name", page: "New Team" },
      ]);
      expect(s.kept).toBe(1);
      expect(s.unmatched).toEqual(["Nobody", "Gone (no logo on Gone Team)"]);
      expect([...readFileSync(join(dir, "c9.png"))]).toEqual([7]);
      expect(readFileSync(join(dir, "keep.png"), "utf8")).toBe("mine");
      expect(existsSync(join(dir, "SOURCES.tsv"))).toBe(true);
      expect(fetched).toEqual(["https://img.test/File:Cloud9logo.png", "https://img.test/File:New Teamlogo square.png"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
