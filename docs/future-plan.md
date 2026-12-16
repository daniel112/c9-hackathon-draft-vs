# Future plan: scheduled solo queue crawler, BigQuery, public solo queue release

> **Status: not started.** Written 2026-12-14 to be executed later. Nothing here is built yet.
> All prices are Google Cloud / Firebase list prices as known when this was written. **Check the pricing pages before relying on any number** (BigQuery, Cloud Run, Firebase Hosting); the sizes marked *estimate* must be measured in phase 1.

## Goal

1. Crawl ranked solo queue (Diamond+) on a schedule, with no one running commands.
2. Store every match in a cloud database (BigQuery), not on a laptop, so the data can be queried and reshaped whenever needed and grows without limits.
3. Keep publishing the aggregated stats to the Firebase data site, so the game always has fresh numbers.
4. Release a **solo-queue-only** version of the game to the public.

Players never touch BigQuery. The game only downloads the published stats file from the CDN, so the number of players changes hosting costs, never BigQuery costs.

## Contents

- [Architecture](#architecture)
- [Phases](#phases) (checklists)
- [Guardrails](#guardrails)
- [Tradeoffs](#tradeoffs)
- [Cost simulations](#cost-simulations)
- [Open questions](#open-questions)

## Architecture

```
launchd on your Mac (phase 3a)   or   Cloud Scheduler ──► Cloud Run Job "soloq-crawl" (phase 3b)
  └─► npm run soloq-cron   (same command in both places)
        1. lock: skip if a run is still going (runs table)
        2. for each region in SOLOQ_REGIONS: crawl with a time budget ──► BigQuery dataset `soloq`
        3. build stats from BigQuery (last 14 days of `matches`)       ──► stats-soloq-{platform}.json
        4. publish-soloq (on its own cadence, see phase 4)             ──► Firebase data site /soloq/
        5. write one row to `runs`

Nothing is stored on the machine that runs the crawler: matches go straight to BigQuery.

Players ──► app (static files on a CDN) ──► https://c9-hackathon-data.web.app/soloq/manifest.json + stats file
You     ──► BigQuery console / bq / notebooks for any analysis
```

What already exists and is reused unchanged: the rate-limited Riot client (`riot/client.ts`), the crawl order and windowing (`riot/crawl.ts`), `slimMatch()` (`riot/match.ts`), `buildSoloqStats()` (`build-soloq-stats.ts`), `publish-soloq.ts` and its `assertOnlySoloq` check, and the app's manifest loading (`lib/stats.ts`).

## Phases

### Phase 0: prerequisites

- [ ] **Riot key that doesn't expire.** Development keys expire every 24 hours, so a schedule can't run on one. Apply for a **Personal API Key** at developer.riotgames.com (same rate limits as a dev key, about 2,000 matches an hour). For the public release (phase 5) register the product for a **Production key**.
- [ ] **GCP project** `c9-hackathon` (already has billing, because Cloud Run needs it). Enable BigQuery. Cloud Run, Cloud Scheduler, Secret Manager and Artifact Registry are only needed for phase 3b.
- [ ] **Budget alerts** on the billing account at $5, $20 and $50 per month, emailed to you. Do this before anything runs.
- [ ] **Measure one full match.** Download one match-v5 response, check its size (minified and gzipped) and replace the 80 KB *estimate* used in the [cost simulations](#cost-simulations).

**Done when:** a non-expiring key works with `npm run crawl-soloq -- --max-matches 10`, and budget alerts exist.

### Phase 1: BigQuery dataset and tables

Dataset `soloq`, location `US`, storage billed by **physical (compressed) bytes**. JSON compresses well, so this is usually several times cheaper than logical billing; confirm in the console after a week of data.

All tables only ever get rows added. BigQuery limits how often existing rows can be updated, so "this player was crawled again" is a new row, not an update.

```sql
CREATE SCHEMA soloq OPTIONS (location = 'US', storage_billing_model = 'PHYSICAL');

-- Full match-v5 response, for questions nobody has thought of yet. Expires after 120 days.
CREATE TABLE soloq.matches_raw (
  match_id    STRING    NOT NULL,
  platform    STRING    NOT NULL,   -- na1, euw1, …
  game_start  TIMESTAMP NOT NULL,
  patch       STRING,
  seed_tier   STRING,               -- tier of the player whose history led to this game
  ingested_at TIMESTAMP NOT NULL,
  data        JSON      NOT NULL    -- match-v5 MatchDto, player names stripped (see Guardrails)
)
PARTITION BY DATE(game_start)
CLUSTER BY platform, patch
OPTIONS (partition_expiration_days = 120, require_partition_filter = TRUE);

-- The slim record slimMatch() builds today. Small; kept forever; the stats are built from it.
CREATE TABLE soloq.matches (
  match_id    STRING NOT NULL,
  platform    STRING NOT NULL,
  patch       STRING NOT NULL,
  game_start  TIMESTAMP NOT NULL,
  duration_s  INT64,
  seed_tier   STRING,
  winner      STRING,               -- "100" (blue) or "200" (red)
  blue        ARRAY<STRING>,        -- Riot championIds in lane order: top, jungle, mid, bot, support
  red         ARRAY<STRING>,
  bans        ARRAY<STRING>,
  names       JSON,                 -- championId → Riot championName, for id mapping
  ingested_at TIMESTAMP NOT NULL
)
PARTITION BY DATE(game_start)
CLUSTER BY platform, patch;

-- Replaces players.json: one row each time a player's match list is read.
CREATE TABLE soloq.player_visits (
  puuid STRING NOT NULL, platform STRING NOT NULL, tier STRING, crawled_at TIMESTAMP NOT NULL
)
PARTITION BY DATE(crawled_at) CLUSTER BY platform
OPTIONS (partition_expiration_days = 30);

-- Replaces skipped.txt.
CREATE TABLE soloq.skipped (
  match_id STRING NOT NULL, platform STRING NOT NULL, reason STRING, at TIMESTAMP NOT NULL
)
PARTITION BY DATE(at)
OPTIONS (partition_expiration_days = 30);

-- One row per region per scheduled run: the job's health log.
CREATE TABLE soloq.runs (
  run_id STRING, platform STRING, started_at TIMESTAMP, ended_at TIMESTAMP,
  saved INT64, skipped INT64, players INT64, requests INT64, status STRING, error STRING,
  host STRING   -- "mac" or "cloud", so gaps can be traced to where the crawler ran
);

-- Streaming inserts are retried, so a match can land twice. Read through these views.
CREATE VIEW soloq.matches_dedup AS
SELECT * FROM soloq.matches
QUALIFY ROW_NUMBER() OVER (PARTITION BY match_id ORDER BY ingested_at) = 1;
```

Put this DDL in the repo as `packages/pipeline/sql/soloq.sql`, so the dataset can be rebuilt from scratch.

**Done when:** the tables exist and a test insert from the console appears in `matches_dedup` once.

### Phase 2: crawler writes to BigQuery

`crawl()` only touches storage through `CrawlStore`'s `seen`, `saveMatch`, `skip`, `players` and `savePlayers`. So:

- [ ] Extract a `MatchStore` interface from `CrawlStore` (make its methods async). Keep the file store for local development and tests.
- [ ] Add `BigQueryStore` (`riot/bigquery-store.ts`, using `@google-cloud/bigquery`):
  - On start, load `seen` from `matches` and `skipped` for the platform, limited to the last `days + 1` days (cheap: partition-filtered, ids only).
  - Load each listed player's last visit: `SELECT puuid, MAX(crawled_at) FROM player_visits WHERE platform = @p GROUP BY puuid`.
  - Buffer rows and insert in batches of about 100, using `match_id` as the insert id so retries don't duplicate. Flush on exit and on SIGTERM (Cloud Run sends it before the timeout).
  - Write each match to both `matches_raw` (after stripping names, see [Guardrails](#guardrails)) and `matches`.
- [ ] `--store file|bigquery` option on `crawl-soloq` (default `file`, so nothing local changes).
- [ ] `--max-minutes <n>` option: stop cleanly after n minutes, so a run always ends before the next one starts.
- [ ] **Champion ids without GRID (do this first).** Solo queue stats map Riot champions to GRID `character_id`s, using `meta/characters.csv` or `generated/stats.json`. Neither may go into a cloud image: CLAUDE.md allows GRID-derived files only in the hosted app's container. Switch solo queue stats to Riot ids (Data Dragon keys), and make the app map them to its champion list by name at load time. Check that icons, the AI and every panel still find every champion.
- [ ] `stats-soloq --from bigquery`: read the last 14 days from `matches_dedup` instead of `matches.jsonl`, then call `buildSoloqStats()` with the Riot-id mapper. The job then needs no GRID file at all.
- [ ] New CLI `soloq-cron.ts`: lock → crawl each region in `SOLOQ_REGIONS` → stats → (publish, phase 4) → write `runs` → unlock. The lock is a `runs` row with status `running` younger than the job timeout, so a Mac run and a cloud run can never overlap. `--host mac|cloud` is written to `runs.host`.
- [ ] Tests: `BigQueryStore` against a fake client (the same style as `soloq.test.ts`), `--max-minutes` with the injectable clock `crawl()` already takes.

**Done when:** `npm run soloq-cron` run locally (with `gcloud auth application-default login`) adds a few hundred matches to BigQuery, a second run skips them all, and the stats file it builds equals the one built from the same matches locally.

### Phase 3a: run it on a schedule on your Mac (start here)

The cheapest setup: the Mac does the crawling (free compute), BigQuery holds the data. Nothing but the public Data Dragon cache is written to the Mac. Same `soloq-cron` command as phase 3b, so moving to the cloud later changes only where it runs.

- [ ] **Service account `soloq-crawler`** with the same roles as phase 3b (BigQuery Data Editor on the `soloq` dataset only, BigQuery Job User). Make it now even though it's local: the Mac acts as this account, not as you, so a bug or a leaked token can only touch the `soloq` dataset.
- [ ] **Credentials without a key file:** give your user the Service Account Token Creator role on `soloq-crawler`, then run
  `gcloud auth application-default login --impersonate-service-account soloq-crawler@c9-hackathon.iam.gserviceaccount.com`.
  The BigQuery client picks this up automatically. No downloadable key exists, so there's nothing to leak or commit. (If a key file is ever needed instead, keep it outside the repo at `~/.config/draft-vs/`, `chmod 600`, and point `GOOGLE_APPLICATION_CREDENTIALS` at it.)
- [ ] **Riot key** stays in `.env` (git-ignored, guarded by `check-data`), as today.
- [ ] **`scripts/soloq-launchd.sh install | uninstall | status`** writes and loads `~/Library/LaunchAgents/com.draftvs.soloq-cron.plist`:
  - `StartCalendarInterval` at 00:00, 06:00, 12:00 and 18:00 (scenario A), later every 2 hours (scenario B);
  - runs `caffeinate -i <absolute path to node> … soloq-cron --store bigquery --max-minutes 50 --host mac` from the repo folder. `caffeinate -i` keeps the Mac awake until the run ends; launchd doesn't load your shell profile, so `node` and `npm` need absolute paths (nvm installs are not on its `PATH`);
  - logs to `~/Library/Logs/draft-vs/soloq-cron.log`.
- [ ] **Sleep:** if the Mac is asleep at a scheduled time, launchd runs the job once when it wakes (missed runs are not stacked). A gap only means fewer matches; the next run catches up on each player's games from the last 14 days. Optional: `sudo pmset repeat wakeorpoweron MTWRFSU 05:55:00` wakes the Mac before a run. That's a system setting, so you decide and run it yourself.
- [ ] **Publishing (phase 4)** works from the Mac with your own `firebase login`; no deploy service account needed.
- [ ] README section on installing and removing the launchd job.

**Done when:** a week of runs shows in `runs` with `host = 'mac'`, every gap matches a time the Mac was off or offline, and `generated/soloq/` gets no new match files.

**Move to phase 3b when** crawling must not depend on your laptop (travel, a closed lid, a team using the data), or when a production key and more regions make runs long enough to tie up the Mac.

### Phase 3b: run it on a schedule in the cloud

- [ ] Docker target for the pipeline only (`Dockerfile.pipeline` or a build stage): Node, `packages/pipeline`, `packages/shared`. **No GRID-derived file** (no `stats.json`, `positions.json`), no `apps/`. Add a check that fails the image build if one is present.
- [ ] Service account `soloq-crawler`: BigQuery Data Editor **on the `soloq` dataset only**, BigQuery Job User on the project, Secret Accessor on `riot-api-key` only.
- [ ] Secret Manager secret `riot-api-key`, mounted as `RIOT_API_KEY`.
- [ ] Cloud Run Job `soloq-crawl`: 1 vCPU, 512 MiB, 1 task, parallelism 1, task timeout 60 min, max retries 0.
- [ ] Cloud Scheduler: start with **4 runs a day** (scenario A below); raise to every 2 hours (scenario B) once costs look right for a week.
- [ ] `scripts/deploy-soloq-job.sh`, in the style of `deploy-cloud-run.sh`.
- [ ] Alternative if compute cost matters (see [Tradeoffs](#tradeoffs)): one always-free `e2-micro` VM running `soloq-cron` from a systemd timer, writing to the same BigQuery tables.

**Done when:** a week of scheduled runs shows in `runs` with no failures, and the bill matches the simulation within a factor of two.

### Phase 4: publish fresh stats automatically

- [ ] On the Mac (3a), `publish-soloq` uses your own `firebase login`. In the cloud (3b), give the job a service account allowed to deploy Firebase Hosting (role: Firebase Hosting Admin).
- [ ] Publish **at most once a day**, and on a new patch. Every publish makes every returning player download the stats file again (see the hosting simulation), so publishing every 2 hours multiplies hosting cost for little gain.
- [ ] Skip publishing if the new stats file has fewer games than a minimum (for example 5,000), so a bad run never replaces good data.
- [ ] `assertOnlySoloq` stays exactly as strict as it is.

**Done when:** the data site's `manifest.json` updates daily without anyone running a command.

### Phase 5: public solo-queue-only release

- [ ] **Riot approval.** Register the product with Riot and get a Production key before the game is public. Read the [Developer Policies](https://developer.riotgames.com/policies/general) and Riot's fan-content rules, and confirm that a public game using champion art is allowed. **Don't launch until this is confirmed.**
- [ ] **Solo-queue-only build.** Add a build flag (for example `VITE_EDITION=soloq`) that:
  - turns `SOLOQ_ENABLED` on (it's `false` today in `apps/booth/src/lib/stats.ts`) and makes Solo queue the only source,
  - hides Pro draft, pro teams and the Pro leaderboard,
  - stops the Vite plugin copying `stats.json`, `positions.json` and `team-logos/` into the build (`stats.json` and `positions.json` come from GRID, which is licensed for the hackathon only; the pro team logos aren't needed without Pro draft).
- [ ] A check, like `check-no-data.sh`, that fails the release build if `dist/` contains `stats.json`, `positions.json` or `team-logos/`.
- [ ] Champion ids are already Riot ids (done in phase 2), so the release build needs no GRID file to show solo queue stats.
- [ ] **Hosting.** Move the static app to a CDN host (see [Tradeoffs](#tradeoffs) and the [hosting simulation](#hosting-what-players-cost)).
- [ ] **Leaderboard.** Today it's stored per device (`leaderboard.ts`, browser storage), which costs nothing. A global leaderboard is a separate project (Firestore plus protection against faked scores) and isn't needed for launch.
- [ ] Privacy: the app sends no player data anywhere today; keep it that way, and say so in the "ⓘ Data" panel.

**Done when:** the public URL serves a build with only Solo queue, `dist/` contains no GRID-derived file, and Riot has approved the product.

## Guardrails

### Cost

| Guardrail | Where | Protects against |
|---|---|---|
| Budget alerts at $5 / $20 / $50 | Billing account | Any surprise, early |
| `require_partition_filter = TRUE` on `matches_raw` | Table option | Queries that read every day of full matches |
| `maximum_bytes_billed` ≈ 50 GB for interactive work (`bq query --maximum_bytes_billed=50000000000`, or the console's query settings) | Each query / project default | One query reading hundreds of GB |
| Dry run before big queries (`bq query --dry_run`, or the console's estimate) | Habit | Guessing a query's size |
| `partition_expiration_days = 120` on `matches_raw`; 30 on `player_visits`, `skipped` | Table options | Storage growing forever |
| Dashboards and repeated queries read `matches`, never `matches_raw` | Habit | The [query cliff](#the-query-cliff) |
| Fields queried often get a typed column in `matches` or a scheduled summary table | Phase 2 onwards | Re-reading the JSON column |
| `--max-minutes`, 1 task, no retries, 60-min timeout | Cloud Run Job | Runaway or overlapping compute |
| Publish at most daily | Phase 4 | Players re-downloading stats all day |

### Data and licensing

- **GRID never goes to the cloud.** The job's image contains no GRID data and no GRID-derived file, not even the committed `stats.json` (CLAUDE.md allows those only in the hosted app's container). Champion mapping uses Riot ids (phase 2). BigQuery holds Riot data only. The public release ships nothing GRID-derived (phase 5 check).
- **Strip player names before storing.** Before inserting into `matches_raw`, remove each participant's `riotIdGameName`, `riotIdTagline`, `summonerName`, `summonerId` and `profileIcon`. Keep `puuid` (needed to follow players) but nothing human-readable.
- **The BigQuery dataset is private.** Only your account and the crawler's service account have access. Never share it publicly or give it to the app.
- **Only aggregates are published.** `publish-soloq` and its `assertOnlySoloq` check stay as strict as they are: no raw matches, no puuids, no GRID data.
- **The Riot key lives in Secret Manager only.** Never in the image, a build arg or the app.
- **Never delete data by hand without asking.** Old data leaves through partition expiry, not manual deletes.

### Reliability

- The crawl stays resumable: a killed run loses at most one unflushed batch, and the next run skips everything already saved.
- `runs` shows every run's result; a failed run must not block the next one (the lock expires with the job timeout).
- A stats file with too few games is never published.

## Tradeoffs

| Decision | Chosen | Alternatives | Why |
|---|---|---|---|
| Database | **BigQuery** | Postgres (Cloud SQL, Neon, Supabase); Firestore | The work is "add matches, then run big aggregate queries", which BigQuery is built for, with no server to size and a free tier that covers this size. Postgres is better for fast single-row reads and frequent updates, which this doesn't need. Firestore caps documents at 1 MB and bills per read. |
| Keep full matches | **Yes, 120 days, names stripped** | Slim records only; keep everything forever | Full matches let new questions be answered without a re-crawl. 120 days covers several patches; old patches matter little for drafting. Forever is cheap in storage but makes careless queries expensive. |
| Storage billing | **Physical (compressed)** | Logical | JSON compresses several times; physical is usually cheaper for this data. Check after a week; it can be switched. |
| Inserts | **Streaming, batches of ~100** | Load jobs (free, files staged in Cloud Storage) | Simpler, nothing to stage, and free at this volume (first 2 TB a month of the Storage Write API). Load jobs are worth it only at production-key volumes. |
| Updates to player state | **Append `player_visits`, take the latest** | Update a `players` row | BigQuery limits row updates; appending is free and keeps history. |
| Where the crawler runs | **Your Mac first (3a), Cloud Run Job later (3b)** | Always-free `e2-micro` VM | The Mac costs nothing and stores nothing locally (data goes straight to BigQuery), but only crawls while awake and online. Cloud Run needs nothing kept running and scales to more regions, but bills the whole run although the crawler mostly waits on rate limits ([compute simulation](#crawler-compute)). A cheap VM is the cloud option once runs are long. |
| Publishing cadence | **Daily, plus new patches** | Every run | Each publish costs a re-download per returning player; draft stats barely move in a few hours. |
| App hosting for the public release | **A static CDN host** (Firebase Hosting or Cloudflare Pages) | Cloud Run (today) | The app is static files. CDN hosts are built for that; Cloudflare Pages has no bandwidth charge at all. |
| Global leaderboard | **Not at launch** | Firestore | Per-device boards cost nothing; a global one needs anti-cheat work first. |

## Cost simulations

### Assumptions

| Input | Value | Source |
|---|---|---|
| Slim match | 450 bytes | Measured: 2,000 matches = 0.9 MB |
| Full match (JSON, uncompressed) | 80 KB | **Estimate**; measure in phase 0 |
| Compression for physical billing | 6× | **Estimate**; check after a week |
| Stats file | 3.0 MB, 260 KB gzipped | Measured, `stats-soloq-na1.json` (2,000 games) |
| Crawl speed, personal/dev key | ~2,000 matches an hour | Measured (`docs/data.md`) |
| BigQuery storage | $0.02 / GB-month active logical, $0.01 after 90 days untouched; physical ×2 those rates; first 10 GB free | List price |
| BigQuery queries | $6.25 / TB read; first 1 TB a month free | List price |
| BigQuery streaming (Storage Write API) | First 2 TB a month free | List price |
| Cloud Run Jobs | $0.000018 / vCPU-second, $0.000002 / GiB-second; about 180,000 vCPU-s and 360,000 GiB-s a month free | List price; confirm the free tier applies to jobs |
| Hosting egress | Firebase Hosting ~$0.15 / GB after ~10 GB a month; Cloud Run ~$0.12 / GB; Cloudflare Pages $0 | List price |

### Crawl scenarios

| Scenario | Setup | New matches a day | Full matches a month (logical) |
|---|---|---|---|
| **A: light** | Personal key, NA, 4 runs × 50 min a day | ~6,700 | ~16 GB |
| **B: steady** | Personal key, NA, every 2 h × 50 min | ~20,000 | ~48 GB |
| **C: scaled** | Production key, 3 regions, capped at ~200,000 a day | ~200,000 | ~480 GB |

### BigQuery storage, monthly (steady state)

With the plan's retention: full matches kept 120 days (about 90 days active + 30 days long-term), slim records forever.

| Scenario | Full matches kept | Logical billing | Physical billing (6×) | Slim table after 1 year |
|---|---|---|---|---|
| A | ~64 GB | ~$1 | ~$0.40 | ~1 GB, free |
| B | ~192 GB | ~$3 | ~$1.10 | ~3 GB, free |
| C | ~1.9 TB | ~$34 | ~$11 | ~30 GB, ~$0.60 |
| B, **no expiry**, after 1 year | ~580 GB | ~$7 | ~$2.50 | ~3 GB |

Ingest is free in all three (A–C stay under the 2 TB a month free streaming tier).

### BigQuery queries, monthly

| Workload | A | B | C |
|---|---|---|---|
| Stats build, once a day, last 14 days of slim matches | ~$0 (MBs) | ~$0 | ~$0 |
| Crawler's start-of-run lookups (ids, player visits) | ~$0 | ~$0 | ~$0 |
| One query over **all** kept full matches | ~$0.40 | ~$1.20 | ~$12 |
| One query over the last 7 days of full matches | ~$0.02 | ~$0.07 | ~$0.70 |
| Normal ad hoc use (a few dozen partition-filtered queries) | Free tier | Free tier | ~$5–30 |

The free 1 TB a month covers about 16 full scans in A, 5 in B, and none in C.

#### The query cliff

The way this gets expensive is a repeated query over full matches. A dashboard that reads every kept full match once an hour:

| | A | B | C |
|---|---|---|---|
| Hourly over `matches_raw` (720 runs a month) | ~$280 | ~$860 | ~$8,600 |
| The same dashboard over `matches` (slim) | ~$0 | ~$0 | ~$5 |
| The same, with `maximum_bytes_billed = 50 GB` | Runs | Queries fail instead of billing | Queries fail instead of billing |

JSON columns may be billed for the whole column even when one field is read; check a real query with a dry run. That is why repeated questions get typed columns or a summary table.

### Crawler compute

The crawler mostly waits on Riot's rate limits but Cloud Run bills the whole run.

| Scenario | Run time a month | Your Mac (3a) | Cloud Run Job, 1 vCPU, 512 MiB (3b) | `e2-micro` VM, always free | `e2-small` VM, 24/7 |
|---|---|---|---|---|---|
| A: 4 × 50 min a day | ~100 h | $0 | ~$3 | $0 | ~$13 |
| B: 12 × 50 min a day | ~300 h | $0 | ~$16 | $0 | ~$13 |
| C: 3 regions in parallel, ~20 h a day | ~1,800 h | Not practical (ties up the Mac) | ~$115 | Likely too small | ~$13 (all regions in one process) |

Scheduler and Secret Manager stay within their free tiers. Takeaway: the Mac is free for A and B as long as it's on at run times; in the cloud, Cloud Run Jobs suit A, and from B on a small VM is cheaper, at the cost of patching a machine. Uploading from the Mac to BigQuery is free (inbound transfer and streaming are within free tiers).

### Hosting: what players cost

Each player per month: one full first load (app + stats + the champion art they see, **estimate 5 MB**; measure in phase 5) plus a stats re-download per session after a new publish (260 KB). Assumes 4 sessions a month and daily publishing.

| Monthly players | Transfer | Firebase Hosting | Cloud Run (today) | Cloudflare Pages |
|---|---|---|---|---|
| 1,000 | ~6 GB | $0 | ~$1 | $0 |
| 10,000 | ~60 GB | ~$8 | ~$7 | $0 |
| 100,000 | ~600 GB | ~$90 | ~$70 | $0 |
| 1,000,000 | ~6 TB | ~$900 | ~$650 | $0 |

Publishing every 2 hours instead of daily could add up to the full stats file per session, which is ~25% more transfer at these numbers. A global leaderboard on Firestore would add roughly $0–5 a month at 100,000 players (within or near the free daily reads and writes).

### Total per month

| | BigQuery | Crawler | Hosting (10,000 players) | Total |
|---|---|---|---|---|
| A, your Mac | ~$0–1 | $0 | $0–8 | **~$0–9** |
| B, your Mac | ~$1–3 | $0 | $0–8 | **~$1–11** |
| A, Cloud Run Job | ~$1 | ~$3 | $0–8 | **~$4–12** |
| B, `e2-micro` | ~$1–3 | $0 | $0–8 | **~$1–11** |
| C, `e2-small`, 100,000 players | ~$15–45 | ~$13 | $0–90 | **~$30–150** |

Hosting dominates once there are many players; choosing a CDN host with free bandwidth removes most of it. BigQuery only becomes the big cost through the query cliff, which the guardrails turn into failed queries instead of bills.

## Open questions

- [ ] Riot: does a public game using champion art fit their policies, and what are the data-retention rules for stored match data and puuids?
- [ ] Real size of a full match and the real compression ratio (replace the estimates above).
- [ ] Does the Cloud Run free tier apply to Jobs in this project, and can a Job run with less than 1 vCPU?
- [ ] Which regions to crawl at launch (NA only, or NA + EUW + KR)? Each region needs its own stats file and a region choice in the app.
- [ ] How many games are enough to publish? Set the phase 4 minimum after looking at how stable win rates are with 5,000 vs 20,000 games.
- [ ] One-time backfill: import the 2,000 matches already in `generated/soloq/na1/matches.jsonl` into `matches` (they have no full JSON), or start fresh.
