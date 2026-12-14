/**
 * Downloads official champion square icons from Data Dragon into generated/icons/{championId}.png
 * so the booth can show them with no internet. Riot artwork: kept out of git (generated/ is ignored).
 *
 *   npm run icons      # also runs at the end of `npm run stats`
 *
 * Champions come from generated/stats.json plus any generated/stats-soloq-*.json.
 * Already-downloaded icons are skipped, so reruns are instant and work offline.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LANES, type ChampionInfo, type Lane, type StatsFile } from "@draft-vs/shared";
import { loadDDragon, normalizeName, type DDragonChampions } from "./riot/champions";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const GEN = resolve(ROOT, "generated");
export const ICON_DIR = resolve(GEN, "icons");

/** Data Dragon asset id for each champion, or undefined if Data Dragon doesn't know it. */
export function iconIds(champions: ChampionInfo[], dd: DDragonChampions): Map<string, string | undefined> {
  const byName = new Map<string, string>();
  for (const [key, name] of Object.entries(dd.names)) {
    const id = dd.ids?.[key];
    if (id) byName.set(normalizeName(name), id);
  }
  const out = new Map<string, string | undefined>();
  for (const c of champions) {
    const riotKey = c.id.startsWith("riot-") ? c.id.slice(5) : undefined;
    out.set(c.id, riotKey ? dd.ids?.[riotKey] : byName.get(normalizeName(c.name)));
  }
  return out;
}

/** Riot's position icons (via CommunityDragon), saved as generated/icons/lane-{lane}.png. */
const LANE_ASSET: Record<Lane, string> = { top: "top", jungle: "jungle", mid: "middle", bot: "bottom", support: "utility" };
export const laneIconUrl = (lane: Lane) =>
  `https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-clash/global/default/assets/images/position-selector/positions/icon-position-${LANE_ASSET[lane]}.png`;

/** Download the five lane icons if missing. Returns how many were downloaded. */
/**
 * Riot's minimap objective icons (via CommunityDragon, as fogline uses), saved as generated/icons/objective-{name}.png
 * with "_" as "-" (the app serves only letters, digits and hyphens).
 */
export const OBJECTIVE_ICONS = ["dragon", "dragon_elder", "baron", "riftherald", "grub", "atakhan_v"] as const;
const objectiveIconUrl = (name: string) => `https://raw.communitydragon.org/latest/game/assets/ux/minimap/icons/${name}.png`;

export async function fetchObjectiveIcons(dir = ICON_DIR, fetchBytes: FetchBytes = defaultFetchBytes): Promise<{ downloaded: number; failed: string[] }> {
  let downloaded = 0;
  const failed: string[] = [];
  for (const name of OBJECTIVE_ICONS) {
    const file = resolve(dir, `objective-${name.replaceAll("_", "-")}.png`);
    if (existsSync(file) && statSync(file).size > 0) continue;
    try {
      writeFileSync(file, await fetchBytes(objectiveIconUrl(name)));
      downloaded++;
    } catch {
      failed.push(name);
    }
  }
  return { downloaded, failed };
}

export async function fetchLaneIcons(dir = ICON_DIR, fetchBytes: FetchBytes = defaultFetchBytes): Promise<{ downloaded: number; failed: string[] }> {
  mkdirSync(dir, { recursive: true });
  const out = { downloaded: 0, failed: [] as string[] };
  for (const lane of LANES) {
    const file = resolve(dir, `lane-${lane}.png`);
    if (existsSync(file) && statSync(file).size > 0) continue;
    try {
      writeFileSync(file, await fetchBytes(laneIconUrl(lane)));
      out.downloaded++;
    } catch (e) {
      out.failed.push(`${lane} (${(e as Error).message})`);
    }
  }
  return out;
}

/** Champion splash art framed on the champion (good for wide banners). Not versioned on Data Dragon. */
export const splashUrl = (ddId: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${ddId}_0.jpg`;
export const SPLASH_DIR = resolve(ICON_DIR, "splash");

export const iconUrl = (version: string, ddId: string) =>
  `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${ddId}.png`;

/** Champions from every stats file in generated/. */
export function statsChampions(genDir = GEN): ChampionInfo[] {
  const files = existsSync(genDir) ? readdirSync(genDir).filter((f) => /^stats(-soloq-[a-z0-9]+)?\.json$/.test(f)) : [];
  const all = new Map<string, ChampionInfo>();
  for (const f of files)
    for (const c of (JSON.parse(readFileSync(resolve(genDir, f), "utf8")) as StatsFile).champions) all.set(c.id, c);
  return [...all.values()];
}

type FetchBytes = (url: string) => Promise<Uint8Array>;
const defaultFetchBytes: FetchBytes = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

export interface IconSummary {
  downloaded: number;
  cached: number;
  failed: string[];
  unknown: string[];
}

export async function fetchIcons(opts: {
  champions: ChampionInfo[];
  dd: DDragonChampions;
  dir?: string;
  fetchBytes?: FetchBytes;
  concurrency?: number;
  /** "icon" (square, .png, default) or "splash" (banner art, .jpg) */
  kind?: "icon" | "splash";
}): Promise<IconSummary> {
  const splash = opts.kind === "splash";
  const dir = opts.dir ?? ICON_DIR;
  const fetchBytes = opts.fetchBytes ?? defaultFetchBytes;
  mkdirSync(dir, { recursive: true });
  const ids = iconIds(opts.champions, opts.dd);
  const summary: IconSummary = { downloaded: 0, cached: 0, failed: [], unknown: [] };

  const todo: { champ: ChampionInfo; ddId: string; file: string }[] = [];
  for (const c of opts.champions) {
    const ddId = ids.get(c.id);
    if (!ddId) {
      summary.unknown.push(c.name);
      continue;
    }
    const file = resolve(dir, `${c.id}.${splash ? "jpg" : "png"}`);
    if (existsSync(file) && statSync(file).size > 0) summary.cached++;
    else todo.push({ champ: c, ddId, file });
  }

  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const t = todo[next++]!;
      try {
        let bytes: Uint8Array;
        if (!splash) bytes = await fetchBytes(iconUrl(opts.dd.version, t.ddId));
        else
          try {
            bytes = await fetchBytes(splashUrl(t.ddId));
          } catch {
            // A few champions (e.g. Fiddlesticks) have no "centered" art; use the regular splash.
            bytes = await fetchBytes(splashUrl(t.ddId).replace("/centered/", "/splash/"));
          }
        writeFileSync(t.file, bytes);
        summary.downloaded++;
      } catch (e) {
        summary.failed.push(`${t.champ.name} (${(e as Error).message})`);
      }
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 8 }, worker));
  return summary;
}

/** Fetch icons for every champion in generated/ stats. Never throws: icons are optional (the UI falls back to initials). */
export async function updateIcons(log: (s: string) => void = console.log) {
  try {
    const champions = statsChampions();
    if (!champions.length) return log("icons: no stats files yet, skipped");
    mkdirSync(ICON_DIR, { recursive: true });
    const dd = await loadDDragon(resolve(ICON_DIR, "ddragon.json"));
    if (!dd?.ids) return log("icons: Data Dragon unavailable (offline?), skipped. The app shows initials instead.");
    const s = await fetchIcons({ champions, dd });
    log(`icons: ${s.downloaded} downloaded, ${s.cached} already present (Data Dragon ${dd.version}) → ${ICON_DIR}`);
    if (s.unknown.length) log(`  no Data Dragon match: ${s.unknown.join(", ")}`);
    if (s.failed.length) log(`  failed: ${s.failed.join(", ")}`);
    const sp = await fetchIcons({ champions, dd, dir: SPLASH_DIR, kind: "splash" });
    log(`icons: ${sp.downloaded} splash arts downloaded, ${sp.cached} already present → ${SPLASH_DIR}`);
    if (sp.failed.length) log(`  splash failed: ${sp.failed.join(", ")}`);
    // Summoner's Rift minimap for the simulation screen.
    const mapFile = resolve(ICON_DIR, "map11.png");
    if (!existsSync(mapFile) || statSync(mapFile).size === 0) {
      try {
        writeFileSync(mapFile, await defaultFetchBytes(`https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/map/map11.png`));
        log("icons: minimap downloaded");
      } catch (e) {
        log(`  minimap failed: ${(e as Error).message}`);
      }
    }
    const lanes = await fetchLaneIcons();
    if (lanes.downloaded) log(`icons: ${lanes.downloaded} lane icons downloaded`);
    if (lanes.failed.length) log(`  lane icons failed: ${lanes.failed.join(", ")}`);
    const objectives = await fetchObjectiveIcons();
    if (objectives.downloaded) log(`icons: ${objectives.downloaded} objective icons downloaded`);
    if (objectives.failed.length) log(`  objective icons failed: ${objectives.failed.join(", ")}`);
  } catch (e) {
    log(`icons: skipped (${(e as Error).message})`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void updateIcons();
}
