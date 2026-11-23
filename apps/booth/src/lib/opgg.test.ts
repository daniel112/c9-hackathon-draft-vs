import { describe, expect, it } from "vitest";
import { parseOpggLink } from "./opgg";

describe("OP.GG multisearch links (Clash mode)", () => {
  it("extracts region and Riot IDs", () => {
    const t = parseOpggLink("https://op.gg/lol/multisearch/na?summoners=dannyel%23zona%2Cwardbox%23666");
    expect(t.region).toBe("na");
    expect(t.players).toEqual([
      { gameName: "dannyel", tagLine: "zona" },
      { gameName: "wardbox", tagLine: "666" },
    ]);
  });

  it("handles spaces, plain separators, duplicates and other regions", () => {
    const t = parseOpggLink("https://www.op.gg/lol/multisearch/euw?summoners=Some Name#EUW, other#1234,some name#euw");
    expect(t.region).toBe("euw");
    expect(t.players.map((p) => `${p.gameName}#${p.tagLine}`)).toEqual(["Some Name#EUW", "other#1234"]);
  });

  it("rejects bad links", () => {
    expect(() => parseOpggLink("not a link")).toThrow(/isn't a link/);
    expect(() => parseOpggLink("https://example.com/lol/multisearch/na?summoners=a%23b")).toThrow(/op.gg/);
    expect(() => parseOpggLink("https://op.gg/summoners/na/a-b")).toThrow(/multisearch/);
    expect(() => parseOpggLink("https://op.gg/lol/multisearch/na?summoners=")).toThrow(/no summoners/);
    expect(() => parseOpggLink("https://op.gg/lol/multisearch/na?summoners=noTag")).toThrow(/needs a tag/);
    const six = Array.from({ length: 6 }, (_, i) => `p${i}%23NA1`).join("%2C");
    expect(() => parseOpggLink(`https://op.gg/lol/multisearch/na?summoners=${six}`)).toThrow(/at most 5/);
  });
});
