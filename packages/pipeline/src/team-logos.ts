/**
 * Downloads pro team logos from Leaguepedia (lol.fandom.com, public MediaWiki/Cargo API, no key)
 * into team-logos/{team_id}.png at the repo root. Logos are the teams' trademarks: the folder is
 * git-ignored and never committed.
 *
 *   npm run team-logos
 *
 * Files already in team-logos/ are kept, so hand-made overrides (e.g. an official Cloud9 logo) win.
 * Teams come from generated/stats.json (run `npm run stats` first).
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StatsFile, TeamInfo } from "@draft-vs/shared";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const TEAM_LOGO_DIR = resolve(ROOT, "team-logos");
const API = "https://lol.fandom.com/api.php";
const USER_AGENT = "draft-vs-hackathon/0.1 (team logo fetch)";
const SPONSOR_WORDS = /^(esports|gaming|kia|alienware|honda|team)$/i;

type FetchJson = (params: Record<string, string>) => Promise<unknown>;
type FetchBytes = (url: string) => Promise<Uint8Array>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Leaguepedia rate-limits anonymous API use, so requests are paced and rate-limit errors retried. */
const defaultFetchJson: FetchJson = async (params) => {
  const url = `${API}?${new URLSearchParams({ ...params, format: "json" })}`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    const body = (await r.json()) as { error?: { code?: string; info?: string } };
    await wait(1500); // be gentle with a community wiki
    const limited = body.error && /rate ?limit/i.test(`${body.error.code} ${body.error.info}`);
    if (!limited || attempt >= 4) return body;
    const pause = 15_000 * (attempt + 1);
    console.log(`  Leaguepedia rate limit, waiting ${pause / 1000}s…`);
    await wait(pause);
  }
};
const defaultFetchBytes: FetchBytes = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!r.ok) throw new Error(`${r.status}`);
  await wait(200);
  return new Uint8Array(await r.arrayBuffer());
};

const quote = (s: string) => `"${s.replace(/"/g, '\\"')}"`;

/** GRID names Leaguepedia knows differently (checked against its TeamRedirects table). */
const LEAGUEPEDIA_NAMES: Record<string, string> = {
  "LEVIATÁN": "Leviatan",
  LYON: "LYON (2024 American Team)",
  "NONGSHIM RED FORCE": "Nongshim RedForce",
  "RED Kalunga": "RED Canids",
};

/** Names to try for a GRID team, most specific first: "Cloud9 Kia" → ["Cloud9 Kia", "Cloud9"]. */
export function candidateNames(name: string): string[] {
  const out = [name];
  if (LEAGUEPEDIA_NAMES[name]) out.push(LEAGUEPEDIA_NAMES[name]);
  const words = name.split(/\s+/);
  while (words.length > 1 && SPONSOR_WORDS.test(words[words.length - 1]!)) {
    words.pop();
    out.push(words.join(" "));
  }
  return [...new Set(out)];
}

interface CargoRow<T> {
  title: T;
}

/** Leaguepedia page name for each candidate name, via the TeamRedirects table (case-insensitive). */
async function resolvePages(names: string[], fetchJson: FetchJson): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < names.length; i += 20) {
    const chunk = names.slice(i, i + 20);
    const res = (await fetchJson({
      action: "cargoquery",
      tables: "TeamRedirects",
      fields: "AllName,_pageName=Team",
      where: chunk.map((n) => `AllName=${quote(n)}`).join(" OR "),
      limit: "500",
    })) as { cargoquery?: CargoRow<{ AllName: string; Team: string }>[]; error?: { info?: string } };
    if (res.error) throw new Error(`Leaguepedia: ${res.error.info ?? "error"}`);
    for (const r of res.cargoquery ?? []) out.set(r.title.AllName.toLowerCase(), r.title.Team);
  }
  return out;
}

/** Logo file name per Leaguepedia team page. */
async function teamImages(pages: string[], fetchJson: FetchJson): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < pages.length; i += 20) {
    const chunk = pages.slice(i, i + 20);
    const res = (await fetchJson({
      action: "cargoquery",
      tables: "Teams",
      fields: "Name,Image",
      where: chunk.map((n) => `Name=${quote(n)}`).join(" OR "),
      limit: "500",
    })) as { cargoquery?: CargoRow<{ Name: string; Image: string }>[]; error?: { info?: string } };
    if (res.error) throw new Error(`Leaguepedia: ${res.error.info ?? "error"}`);
    for (const r of res.cargoquery ?? []) {
      const key = r.title.Name.toLowerCase();
      if (r.title.Image && !out.has(key)) out.set(key, r.title.Image);
    }
  }
  return out;
}

/** A 128px PNG URL for a wiki file. */
async function imageUrl(file: string, fetchJson: FetchJson): Promise<string | undefined> {
  const res = (await fetchJson({
    action: "query",
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "128",
    titles: `File:${file}`,
  })) as { query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string }[] }> } };
  const info = Object.values(res.query?.pages ?? {})[0]?.imageinfo?.[0];
  return info?.thumburl ?? info?.url;
}

export interface LogoSummary {
  downloaded: { team: string; page: string }[];
  kept: number;
  unmatched: string[];
  failed: string[];
}

export async function fetchTeamLogos(opts: {
  teams: TeamInfo[];
  dir?: string;
  fetchJson?: FetchJson;
  fetchBytes?: FetchBytes;
}): Promise<LogoSummary> {
  const dir = opts.dir ?? TEAM_LOGO_DIR;
  const fetchJson = opts.fetchJson ?? defaultFetchJson;
  const fetchBytes = opts.fetchBytes ?? defaultFetchBytes;
  mkdirSync(dir, { recursive: true });
  const summary: LogoSummary = { downloaded: [], kept: 0, unmatched: [], failed: [] };

  const todo = opts.teams.filter((t) => {
    const f = resolve(dir, `${t.id}.png`);
    const have = existsSync(f) && statSync(f).size > 0;
    if (have) summary.kept++;
    return !have;
  });
  if (!todo.length) return summary;

  const pages = await resolvePages([...new Set(todo.flatMap((t) => candidateNames(t.name)))], fetchJson);
  const pageOf = new Map<string, string>();
  for (const t of todo) {
    const page = candidateNames(t.name)
      .map((n) => pages.get(n.toLowerCase()))
      .find(Boolean);
    if (page) pageOf.set(t.id, page);
    else summary.unmatched.push(t.name);
  }
  const images = await teamImages([...new Set(pageOf.values())], fetchJson);

  const sources: string[] = [];
  for (const t of todo) {
    const page = pageOf.get(t.id);
    if (!page) continue;
    // Some team pages leave their Image field empty although the wiki has the usual
    // "{page}logo square.png" file (e.g. LYON, Rogue), so fall back to that name.
    const file = images.get(page.toLowerCase()) ?? `${page}logo square.png`;
    try {
      const url = await imageUrl(file, fetchJson);
      if (!url) {
        summary.unmatched.push(`${t.name} (no logo on ${page})`);
        continue;
      }
      writeFileSync(resolve(dir, `${t.id}.png`), await fetchBytes(url));
      summary.downloaded.push({ team: t.name, page });
      sources.push(`${t.id}\t${t.name}\t${page}\t${url}`);
    } catch (e) {
      summary.failed.push(`${t.name} (${(e as Error).message})`);
    }
  }
  if (sources.length) {
    const log = resolve(dir, "SOURCES.tsv");
    const prev = existsSync(log) ? readFileSync(log, "utf8") : "team_id\tgrid_name\tleaguepedia_page\turl\n";
    writeFileSync(log, prev + sources.join("\n") + "\n");
  }
  return summary;
}

async function main() {
  const statsFile = resolve(ROOT, "generated/stats.json");
  if (!existsSync(statsFile)) throw new Error("generated/stats.json not found. Run `npm run stats` first.");
  const teams = (JSON.parse(readFileSync(statsFile, "utf8")) as StatsFile).teams ?? [];
  const s = await fetchTeamLogos({ teams });
  console.log(`team logos: ${s.downloaded.length} downloaded, ${s.kept} already present → ${TEAM_LOGO_DIR}`);
  for (const d of s.downloaded) if (d.page.toLowerCase() !== d.team.toLowerCase()) console.log(`  ${d.team} → Leaguepedia "${d.page}"`);
  if (s.unmatched.length) console.log(`  not found (monogram shown): ${s.unmatched.join(", ")}`);
  if (s.failed.length) console.log(`  failed: ${s.failed.join(", ")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
