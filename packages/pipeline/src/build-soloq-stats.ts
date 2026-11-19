/**
 * Turns crawled solo queue matches (generated/soloq/{platform}/matches.jsonl) into
 * generated/stats-soloq-{platform}.json, in the same StatsFile shape as the GRID stats.
 *
 *   npm run stats-soloq                 # NA
 *   npm run stats-soloq -- --region euw
 *
 * Offline-friendly: needs no API key. Data Dragon (champion names) is cached after the first run.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { ChampionInfo, DraftRow, StatsFile } from "@draft-vs/shared";
import { comparePatch, Counter, countGames, type CountGame } from "./counts";
import { ChampionMapper, loadDDragon, loadGridChampions } from "./riot/champions";
import type { SoloqMatch } from "./riot/match";
import { resolvePlatform } from "./riot/regions";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DATA = resolve(ROOT, process.env.STL_DATA_DIR ?? "../stl-hackathon-2026-grid-starter");
const GEN = resolve(ROOT, "generated");

export function buildSoloqStats(matches: SoloqMatch[], mapper: ChampionMapper, info: Record<string, string | number>): StatsFile {
  const used = new Map<string, ChampionInfo>();
  const id = (key: string, m: SoloqMatch) => {
    const c = mapper.map(key, m.names[key]);
    used.set(c.id, c);
    return c.id;
  };

  const games: CountGame[] = matches.map((m) => ({
    patch: m.patch,
    winner: m.winner,
    teams: m.teams.map((t) => ({
      teamId: t.teamId,
      side: t.teamId === "100" ? ("blue" as const) : ("red" as const),
      champs: t.champs.map((k) => id(k, m)),
    })),
  }));
  const counts = countGames(games);

  const draft = new Counter<DraftRow>();
  for (const m of matches)
    for (const key of m.bans) {
      const champ = id(key, m);
      draft.bump(`${champ}|${m.patch}`, () => ({ champ, patch: m.patch, bans: 0, firstPicks: 0 }), (r) => r.bans++);
    }

  return {
    version: 1,
    source: "soloq",
    sourceInfo: info,
    generatedAt: new Date().toISOString(),
    patches: Object.keys(counts.gamesByPatch).sort(comparePatch),
    totalGames: matches.length,
    ...counts,
    champions: [...used.values()].sort((a, b) => a.name.localeCompare(b.name)),
    draft: [...draft.rows.values()],
  };
}

async function main() {
  const { values } = parseArgs({ options: { region: { type: "string", default: "na" } } });
  const platform = resolvePlatform(values.region!);
  const input = resolve(GEN, "soloq", platform, "matches.jsonl");
  if (!existsSync(input)) throw new Error(`No crawled matches at ${input}. Run: npm run crawl-soloq -- --region ${values.region}`);

  const matches = readFileSync(input, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SoloqMatch);

  const dd = await loadDDragon(resolve(GEN, "soloq", "ddragon-champions.json"));
  const grid = loadGridChampions(DATA, resolve(GEN, "stats.json"));
  if (!grid.size) console.warn("  no GRID champion list found; all champions get riot-{key} ids");
  const mapper = new ChampionMapper(grid, dd);

  const starts = matches.map((m) => m.start);
  const tiers = [...new Set(matches.map((m) => m.seedTier))].join(", ");
  const stats = buildSoloqStats(matches, mapper, {
    platform,
    queue: "ranked solo (420)",
    tiers: `Diamond+ (seed players: ${tiers})`,
    matches: matches.length,
    from: starts.length ? new Date(Math.min(...starts)).toISOString().slice(0, 10) : "",
    to: starts.length ? new Date(Math.max(...starts)).toISOString().slice(0, 10) : "",
    ddragon: dd?.version ?? "unavailable",
  });

  const out = resolve(GEN, `stats-soloq-${platform}.json`);
  writeFileSync(out, JSON.stringify(stats));
  if (mapper.unmapped.size)
    console.log(`  ${mapper.unmapped.size} champions not in GRID (kept as riot-{key}): ${[...mapper.unmapped.values()].join(", ")}`);
  console.log(
    `wrote ${out} — ${stats.totalGames} games, ${stats.champions.length} champions, ${stats.patches.length} patches ` +
      `(${stats.patches.join(", ")}), ${stats.champLane.length} champ-lane, ${stats.laneMatchups.length} matchup, ` +
      `${stats.synergy.length} synergy rows`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
