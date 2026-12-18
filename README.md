# Draft VS

A League of Legends draft mini game for the Sky's The Limit 2026 hackathon booth. Draft against an AI or a friend. Each draft is scored using real pro-match win rates, matchups and synergies, then a short simulated game plays out. The leaderboard is stored in the browser on the machine you play on, and the booth build runs with no Wi-Fi.

Play the hosted build at https://draft-vs-224867409225.us-central1.run.app (this one needs a connection, see [Offline](#offline)).

## Setup

### Quick start (no data repo needed)

The built stats (`generated/stats.json`, `positions.json`) and icons are committed, so a fresh clone runs straight away:

```bash
npm install
npm run dev        # http://localhost:5173
```

You only need the GRID data repo to **rebuild** the stats (steps 1 and 2 below).

### 1. Get the GRID data repo

Rebuilding the stats needs the hackathon data repo, **[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start)**. Follow its [Quick start](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start) to clone it **next to** this repo, not inside it:

```
c9 hackathon/
├── stl-hackathon-2026-grid-starter/   ← licensed data (never commit)
└── draft-vs/                          ← this repo
```

The full clone is about 1.4 GB. Draft VS only uses League of Legends, so a sparse checkout of `lol` and `meta` is enough:

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set lol meta
```

### 2. Rebuild the stats and run

```bash
npm install
npm run stats      # writes generated/stats.json and positions.json, and downloads champion icons (all committed)
npm run dev        # http://localhost:5173
```

To point at the data somewhere else, set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter`.

Team logos are committed in `team-logos/` (from Leaguepedia; see its README). `npm run team-logos` adds any missing ones; teams without a logo show a monogram.

Champion icons and splash art (for the draft banners) are Riot's official art from Data Dragon, kept in `generated/icons/` (committed, about 24 MB) and bundled into the build, so the booth needs no internet. `npm run stats` fetches new ones; `npm run icons` does it on its own (only missing ones). Without icons the app shows initials.

## Booth mode

Runs the game on one laptop with no internet. Do steps 1–3 while online, then the laptop can go offline.

1. **Install** (needs internet once):

   ```bash
   npm install
   ```

2. **Get the latest solo queue stats.** `generated/stats-soloq-na1.json` is committed, so pulling the repo is enough:

   ```bash
   git pull
   ```

   After a new crawl, whoever ran it rebuilds the file with `npm run stats-soloq -- --region na` and commits it (see [Solo queue data](#solo-queue-data-optional-riot-api)).

3. **Build.** This copies the stats, icons, splash art, logos and fonts into `apps/booth/dist/`. Build again after pulling new code or refreshing the stats; nothing changes until you do.

   ```bash
   npm run build
   ```

4. **Run it** (works offline). Keep this terminal open while the booth runs:

   ```bash
   npm run preview   # http://localhost:4173
   ```

5. **Open http://localhost:4173 full-screen** in a kiosk browser.

- **Leaderboard:** stored in that browser on that laptop. Clearing the browser's data or switching browsers starts an empty board. Shift-click the "Leaderboard" title to export it as CSV or reset it.
- **Check it's offline-ready:** turn off Wi-Fi, reload http://localhost:4173 and play a draft through to the result screen.

### Offline

The booth works with no internet because the laptop serves the app to itself: the stats, icons, splash art, logos and fonts are all in the build, and nothing is fetched from another site except the optional solo queue stats (below).

- **Solo queue stats when offline:** with `VITE_SOLOQ_URL` set, the app tries the published copy, then falls back to the one in the build (the committed `generated/stats-soloq-na1.json`). With neither, drafts use pro games only.
- **The hosted site is not an offline app.** There is no service worker, so the browser doesn't keep a copy: a reload or a new visit with no connection fails. A tab that is already open keeps its stats in memory, but champion art it hasn't shown yet and the minimap data for the result screen are fetched later and won't load.
- `vite-plugin-pwa` and `workbox-window` are listed in `apps/booth/package.json` but not wired into `vite.config.ts`. Wiring them in (precaching the build) is what would make the hosted site work offline after one visit.

### Docker

The [Dockerfile](Dockerfile) builds the app from the committed stats and icons (no data repo, no `npm run stats`) and serves it with nginx ([docker/nginx.conf](docker/nginx.conf)):

```bash
docker build -t draft-vs .
docker run --rm -p 8080:80 draft-vs      # http://localhost:8080
```

- Rebuild the image after `npm run stats` to pick up new numbers.
- Pro draft lane matchups also count Diamond+ solo queue games (half weight), and solo queue fills in for champions pros barely play (so every champion is draftable), read from the published data site: pass `--build-arg VITE_SOLOQ_URL=https://<project>-data.web.app/soloq/` (and optionally `VITE_SOLOQ_REGION`). Without it, or when the data site can't be reached, the image uses the committed `generated/stats-soloq-na1.json` that is built into it. After a new crawl, `npm run stats-soloq` and `npm run publish-soloq` update the live app without a redeploy. `.env` is never copied into the image.
- The site is open, with no password. It serves only the aggregated stats committed to the repo (`stats.json`, `positions.json`, `stats-soloq-na1.json`), never raw GRID data.

### Deploying (Cloud Run)

The hosted app runs this container on Cloud Run:

```bash
sh scripts/deploy-cloud-run.sh
```

The script passes `VITE_SOLOQ_URL=https://c9-hackathon-data.web.app/soloq/` (the published solo queue stats for lane matchups) unless you give your own `--build-arg VITE_SOLOQ_URL=…` or set `VITE_SOLOQ_URL`.

- **Versions:** the release version is `version` in the root `package.json`. The build shows it in the home page footer and the Data panel ("Draft VS v1.1.1") and the deploy script tags the image with it (`draft-vs:v1.1.1-<build time>`). For a release: bump the version, commit, tag `vX.Y.Z`, push, deploy, and add a GitHub release.
- Needs `gcloud` (signed in), Docker, and billing on the GCP project. Settings: `GCP_PROJECT` (default `c9-hackathon`), `GCP_REGION` (`us-central1`), `SERVICE` (`draft-vs`). Arguments after the script name go to `docker build`.
- The service is public (unauthenticated requests allowed). The script prints the URL at the end.
- The solo queue data site stays on Firebase Hosting and stays public: it's Riot API data, not GRID data.

The UI uses [shadcn/ui](https://ui.shadcn.com) with the Cloud9 colours (C9 Blue `#00aeef`, white, grey `#b3b3b3`, black). Each screen has its own URL (`/`, `/draft`, `/result`, `/leaderboard`), so the browser back button works.

## Solo queue data (optional, Riot API)

> **Switched off in the game for now.** `SOLOQ_ENABLED = false` in `apps/booth/src/lib/stats.ts` hides the Solo queue choice, leaderboard tab and Data panel section; every game is Pro draft. The stats are still loaded when available, because Pro draft uses them for lane matchups and to fill in champions pros barely play. The crawler, stats and publishing below are untouched; set it back to `true` to bring it back.

A second dataset: ranked solo queue games played by **Diamond+** players, crawled from the Riot API.

1. Get a key at [developer.riotgames.com](https://developer.riotgames.com). Development keys expire every 24 hours.
2. `cp .env.example .env` and set `RIOT_API_KEY`. `.env` is git-ignored; never commit it.
3. Crawl, then build:

```bash
npm run crawl-soloq                                  # NA, Diamond+, up to 1000 new matches
npm run crawl-soloq -- --region euw --max-matches 5000
npm run stats-soloq -- --region euw                  # → generated/stats-soloq-euw1.json
```

Commit the rebuilt `generated/stats-soloq-{platform}.json` (aggregated counts only, so it's allowed; `npm run check-data` passes it). The crawl in `generated/soloq/` stays local.

Run `npm run crawl-soloq -- --help` for all options. Crawls can be stopped and resumed at any time. With a development key expect about 2,000 matches an hour.

With Solo queue mode switched on, players choose **Pro draft** or **Solo queue draft** on the start screen. The app reads `generated/stats-soloq-na1.json` (set `SOLOQ_PLATFORM=euw1` and so on when running `npm run dev` or `npm run build` to use another region). Without it, the Solo queue option is greyed out. See [docs/data.md](docs/data.md#source-2-riot-api-ranked-solo-queue-diamond).

## Publishing solo queue data (Firebase)

Solo queue stats can be published to a separate Firebase Hosting site, so the booth gets a fresh crawl on its next load without a new app deploy. Only Riot data goes there: the aggregated counts and a manifest. Never GRID data, raw matches or player ids (the publish script refuses).

One-time setup (a free Spark plan is enough):

```bash
npx firebase login                                   # if not logged in
npm run firebase:setup -- <projectId>                # writes .firebaserc (app + data sites)
npx firebase hosting:sites:create <projectId>-data --project <projectId>
```

Then, after each crawl:

```bash
npm run stats-soloq -- --region na
npm run publish-soloq -- --region na                 # → https://<projectId>-data.web.app/soloq/
```

Set `VITE_SOLOQ_URL=https://<projectId>-data.web.app/soloq/` in `.env` before `npm run build`. This repo is set up for project `c9-hackathon`: `VITE_SOLOQ_URL=https://c9-hackathon-data.web.app/soloq/`. The app reads `manifest.json` on every load (never cached) and then the versioned stats file (cached). If the data site can't be reached it falls back to the copy bundled in the build.

Try it locally with no Firebase project: `npm run publish-soloq -- --no-deploy`, `npm run emulators:data` (serves the data site at http://127.0.0.1:5050), and build with `VITE_SOLOQ_URL=http://127.0.0.1:5050/soloq/`.

Riot's policies require a registered app (personal or production key) before this data is public; a development key is for building only.

**Planned:** a scheduled cloud crawler storing matches in BigQuery, and a public solo-queue-only release. Phases, guardrails, tradeoffs and cost estimates are in [docs/future-plan.md](docs/future-plan.md).

## How a game works

Ban and pick in pro draft order (no lanes during the draft). In a pro draft vs a friend, each player can pick their pro team (Player 2 can leave it on random). The AI drafts at human speed: it hovers, sometimes changes its mind, and takes longer on Normal and less time on Pro. Your clock depends on the level: Normal has none, Hard gives 45 seconds per turn, Pro and vs Friend 30 (real draft time). The draft screen keeps the original layout: the teams along the top, your scouting on the left (good picks or best bans on Normal and Friend, and the live draft score), the champion cards with their win and pick rates in the middle, the other team's weak spots, comfort picks and answers to their picks on the right (Normal, Hard and Friend; vs the AI this column doesn't change between turns), and the bans and picks along the bottom. Pro shows only the pre-draft scouting report: no panels, counter-pick hints or live score. Then a 60-second trading phase to swap champions between lanes, then the result. Every draft is scored on the latest pro season (2026: all 16.x patches together), so there is no random patch and everyone on the leaderboard is scored on the same numbers. Full rules: [docs/game-rules.md](docs/game-rules.md).

## How the stats work

See [docs/data.md](docs/data.md) for where the data comes from (GRID), how `generated/stats.json` is built, and how win rates, draft scores and win chances are calculated.

## Data license

Never commit raw GRID data or anything it could be rebuilt from (event files, CSV copies, the per-series caches in `generated/cache/`, databases). The organizers allowed one exception: transformed results that can't be turned back into the original. Only two files qualify:

- `generated/stats.json` (counts only)
- `generated/positions.json` (pooled positions, death spots, map coordinates and minute-by-minute sample paths)

Also committed, because they're Riot data, not GRID data: `generated/icons/` (Riot's public art) and `generated/stats-soloq-{platform}.json` (aggregated solo queue counts, no players or match ids; the crawl in `generated/soloq/` stays local). Everything else in `generated/` stays git-ignored. Run `npm run check-data` before pushing; it enforces this. See [CLAUDE.md](CLAUDE.md#-data-license-rules-most-important) and [docs/data.md](docs/data.md#what-may-be-committed).
