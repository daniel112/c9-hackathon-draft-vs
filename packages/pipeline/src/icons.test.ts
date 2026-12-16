import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchIcons, iconIds, iconUrl } from "./icons";

// Made-up Data Dragon list; only the shape matches the real one.
const dd = {
  version: "1.0.0",
  names: { "62": "Wukong", "20": "Nunu & Willump", "1": "Kai'Sa", "999": "Newchamp" },
  ids: { "62": "MonkeyKing", "20": "Nunu", "1": "Kaisa", "999": "Newchamp" },
};

describe("champion icons", () => {
  it("maps GRID names and riot-{key} ids to Data Dragon asset ids", () => {
    const ids = iconIds(
      [
        { id: "g-wukong", name: "Wukong" },
        { id: "g-nunu", name: "Nunu & Willump" },
        { id: "g-kaisa", name: "Kai'Sa" },
        { id: "riot-999", name: "Newchamp" },
        { id: "g-unknown", name: "Not A Champion" },
      ],
      dd,
    );
    expect(ids.get("g-wukong")).toBe("MonkeyKing");
    expect(ids.get("g-nunu")).toBe("Nunu");
    expect(ids.get("g-kaisa")).toBe("Kaisa");
    expect(ids.get("riot-999")).toBe("Newchamp");
    expect(ids.get("g-unknown")).toBeUndefined();
    expect(iconUrl("1.0.0", "Kaisa")).toBe("https://ddragon.leagueoflegends.com/cdn/1.0.0/img/champion/Kaisa.png");
  });

  it("downloads once, names files by champion id, and skips what it has", async () => {
    const dir = mkdtempSync(join(tmpdir(), "icons-"));
    try {
      const urls: string[] = [];
      const fetchBytes = async (url: string) => {
        urls.push(url);
        if (url.includes("Nunu")) throw new Error("404");
        return new Uint8Array([1, 2, 3]);
      };
      const champions = [
        { id: "g-wukong", name: "Wukong" },
        { id: "g-nunu", name: "Nunu & Willump" },
        { id: "g-unknown", name: "Not A Champion" },
      ];
      const first = await fetchIcons({ champions, dd, dir, fetchBytes });
      expect(first.downloaded).toBe(1);
      expect(first.failed).toEqual(["Nunu & Willump (404)"]);
      expect(first.unknown).toEqual(["Not A Champion"]);
      expect([...readFileSync(join(dir, "g-wukong.png"))]).toEqual([1, 2, 3]);
      expect(existsSync(join(dir, "g-nunu.png"))).toBe(false);

      urls.length = 0;
      const again = await fetchIcons({ champions, dd, dir, fetchBytes });
      expect(again.cached).toBe(1);
      expect(urls.some((u) => u.includes("MonkeyKing"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
