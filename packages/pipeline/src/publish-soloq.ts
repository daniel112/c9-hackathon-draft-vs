/**
 * Publishes solo queue stats (Riot API data only) to the Firebase Hosting "data" site, so the booth
 * picks up a fresh crawl on its next load without redeploying the app.
 *
 *   npm run publish-soloq                 # NA: stage + deploy
 *   npm run publish-soloq -- --region euw
 *   npm run publish-soloq -- --no-deploy  # stage only (for the emulator)
 *
 * Stages into generated/publish/soloq/ (git-ignored):
 *   stats-soloq-{platform}-{version}.json   aggregated counts only, versioned so it can be cached forever
 *   manifest.json                           which file is current for each region, plus games and dates
 * Raw matches (matches.jsonl) and players.json (player ids) are never published.
 * GRID data is never published: anything other than solo queue stats in the folder stops the script.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { StatsFile } from "@draft-vs/shared";
import { resolvePlatform } from "./riot/regions";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const GEN = resolve(ROOT, "generated");
export const PUBLISH_DIR = resolve(GEN, "publish");
const SOLOQ_DIR = resolve(PUBLISH_DIR, "soloq");

export interface SoloqManifestEntry {
  file: string;
  generatedAt: string;
  games: number;
  patches: string[];
  from?: string;
  to?: string;
}
export interface SoloqManifest {
  version: 1;
  regions: Record<string, SoloqManifestEntry>;
}

const ALLOWED = /^(manifest\.json|stats-soloq-[a-z0-9]+-[0-9]{14}\.json)$/;

/** Throws if the publish folder holds anything but solo queue stats and the manifest. */
export function assertOnlySoloq(dir = PUBLISH_DIR) {
  if (!existsSync(dir)) return;
  const bad: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${f.name}` : f.name;
      if (f.isDirectory()) {
        if (r !== "soloq") bad.push(`${r}/`);
        else walk(resolve(d, f.name), r);
      } else if (!rel.startsWith("soloq") || !ALLOWED.test(f.name)) bad.push(r);
    }
  };
  walk(dir, "");
  if (bad.length) throw new Error(`Refusing to publish: unexpected files in ${dir}: ${bad.join(", ")}`);
}

/** Copy one region's stats into the publish folder and update the manifest. Returns the manifest. */
export function stageSoloq(platform: string, statsFile: string, dir = PUBLISH_DIR): SoloqManifest {
  const stats = JSON.parse(readFileSync(statsFile, "utf8")) as StatsFile;
  if (stats.source !== "soloq") throw new Error(`${statsFile} is not solo queue stats (source=${stats.source}). Only Riot data is published.`);
  if (stats.teams || stats.teamChamps) throw new Error(`${statsFile} contains team data; refusing to publish.`);

  const soloqDir = resolve(dir, "soloq");
  mkdirSync(soloqDir, { recursive: true });
  const version = stats.generatedAt.replace(/\D/g, "").slice(0, 14);
  const file = `stats-soloq-${platform}-${version}.json`;
  // Drop older versions of this region.
  for (const f of readdirSync(soloqDir)) if (f.startsWith(`stats-soloq-${platform}-`) && f !== file) rmSync(resolve(soloqDir, f));
  writeFileSync(resolve(soloqDir, file), JSON.stringify(stats));

  const manifestPath = resolve(soloqDir, "manifest.json");
  const manifest: SoloqManifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as SoloqManifest)
    : { version: 1, regions: {} };
  const info = stats.sourceInfo ?? {};
  manifest.regions[platform] = {
    file,
    generatedAt: stats.generatedAt,
    games: stats.totalGames,
    patches: stats.patches,
    from: typeof info.from === "string" ? info.from : undefined,
    to: typeof info.to === "string" ? info.to : undefined,
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  assertOnlySoloq(dir);
  return manifest;
}

function main() {
  const { values } = parseArgs({
    options: { region: { type: "string", default: "na" }, "no-deploy": { type: "boolean", default: false } },
  });
  const platform = resolvePlatform(values.region!);
  const statsFile = resolve(GEN, `stats-soloq-${platform}.json`);
  if (!existsSync(statsFile)) throw new Error(`No ${statsFile}. Run: npm run stats-soloq -- --region ${values.region}`);

  const manifest = stageSoloq(platform, statsFile);
  const e = manifest.regions[platform]!;
  console.log(`staged ${e.file}: ${e.games} games, patches ${e.patches.join(", ")} → ${SOLOQ_DIR}`);
  if (values["no-deploy"]) return;

  const firebase = resolve(ROOT, "node_modules/.bin/firebase");
  const args = ["deploy", "--only", "hosting:data", "--message", `soloq ${platform} ${e.games} games`];
  if (process.env.FIREBASE_PROJECT) args.push("--project", process.env.FIREBASE_PROJECT);
  console.log(`firebase ${args.join(" ")}`);
  const r = spawnSync(firebase, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) throw new Error("firebase deploy failed (see above). Did you run `npm run firebase:setup`?");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const envFile = resolve(ROOT, ".env");
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    main();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
