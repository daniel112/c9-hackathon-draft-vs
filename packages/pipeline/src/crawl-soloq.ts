/**
 * Crawl ranked solo queue matches (Diamond+) from the Riot API into generated/soloq/{platform}/.
 *
 *   npm run crawl-soloq                              # NA, Diamond+, up to 1000 new matches
 *   npm run crawl-soloq -- --region euw --max-matches 5000
 *   npm run crawl-soloq -- --min-tier master --days 7
 *
 * Needs RIOT_API_KEY in .env at the repo root (see .env.example). Safe to stop with Ctrl+C
 * and rerun: matches already saved are never downloaded again.
 * Then run `npm run stats-soloq` to turn the matches into generated/stats-soloq-{platform}.json.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RiotClient, RiotKeyError } from "./riot/client";
import { crawl, CrawlStore, DEFAULT_CRAWL, resolveTier } from "./riot/crawl";
import { resolvePlatform } from "./riot/regions";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const HELP = `Usage: npm run crawl-soloq -- [options]

  --region <na|euw|kr|...>   platform to crawl (default: na)
  --min-tier <tier>          diamond | master | grandmaster | challenger (default: diamond)
  --max-matches <n>          stop after n new matches this run (default: ${DEFAULT_CRAWL.maxMatches})
  --per-player <n>           match ids requested per player, 1-100 (default: ${DEFAULT_CRAWL.perPlayer})
  --days <n>                 only games from the last n days (default: ${DEFAULT_CRAWL.days})
  --diamond-pages <n>        player pages (~205 each) per Diamond division (default: ${DEFAULT_CRAWL.diamondPages})
  --seed <n>                 player shuffle seed (default: random)

Ranked solo queue (queue 420) only. Nothing below Diamond is requested.`;

const int = (v: string | undefined, name: string, def: number, min: number, max = Infinity) => {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${name} must be an integer from ${min} to ${max}`);
  return n;
};

async function main() {
  const { values } = parseArgs({
    options: {
      region: { type: "string", default: "na" },
      "min-tier": { type: "string", default: "diamond" },
      "max-matches": { type: "string" },
      "per-player": { type: "string" },
      days: { type: "string" },
      "diamond-pages": { type: "string" },
      seed: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(HELP);

  const envFile = resolve(ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const platform = resolvePlatform(values.region!);
  const opts = {
    platform,
    minTier: resolveTier(values["min-tier"]!),
    maxMatches: int(values["max-matches"], "max-matches", DEFAULT_CRAWL.maxMatches, 1),
    perPlayer: int(values["per-player"], "per-player", DEFAULT_CRAWL.perPlayer, 1, 100),
    days: int(values.days, "days", DEFAULT_CRAWL.days, 1, 365),
    diamondPages: int(values["diamond-pages"], "diamond-pages", DEFAULT_CRAWL.diamondPages, 1, 200),
    seed: int(values.seed, "seed", Math.floor(Math.random() * 2 ** 31), 0),
  };

  const client = new RiotClient(process.env.RIOT_API_KEY ?? "");
  const store = new CrawlStore(resolve(ROOT, "generated/soloq", platform));
  console.log(`soloq crawl → ${store.dir} (${store.matchCount} matches already saved)`);
  const s = await crawl(client, store, opts);
  console.log(
    `done: ${s.saved} new matches (${s.skipped} skipped), ${s.playersVisited} players, ${s.requests} requests. ` +
      `${s.totalMatches} matches saved for ${platform} in total.\nNext: npm run stats-soloq -- --region ${values.region}`,
  );
}

main().catch((e) => {
  console.error(e instanceof RiotKeyError ? `\n${e.message}\n` : e);
  process.exit(1);
});
