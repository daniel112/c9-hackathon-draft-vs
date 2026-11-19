# Draft VS

A League of Legends draft mini game for the Sky's The Limit 2026 hackathon booth. Draft against an AI or a friend. Each draft is scored using real pro-match win rates, matchups and synergies, then a short simulated game plays out. The leaderboard is stored on the booth machine and works with no Wi-Fi.

## Setup

### 1. Get the GRID data repo

Draft VS needs the hackathon data repo, **[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start)**. Follow its [Quick start](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start) to clone it **next to** this repo, not inside it:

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

### 2. Build the stats and run

```bash
npm install
npm run stats      # writes generated/stats.json and downloads champion icons (both git-ignored)
npm run dev        # http://localhost:5173
```

To point at the data somewhere else, set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter`.

Champion icons are Riot's official squares from Data Dragon, downloaded once into `generated/icons/` and bundled into the build, so the booth needs no internet. `npm run stats` fetches them; `npm run icons` does it on its own (only missing ones). Without icons the app shows initials.

## Booth mode

```bash
npm run build && npm run preview   # http://localhost:4173, fully offline
```

Open it full-screen in a kiosk browser. Shift-click the "Leaderboard" title to export the board as CSV or reset it.

The UI uses [shadcn/ui](https://ui.shadcn.com) with the Cloud9 colours (C9 Blue `#00aeef`, white, grey `#b3b3b3`, black). Each screen has its own URL (`/`, `/draft`, `/result`, `/leaderboard`), so the browser back button works.

## Solo queue data (optional, Riot API)

A second dataset: ranked solo queue games played by **Diamond+** players, crawled from the Riot API.

1. Get a key at [developer.riotgames.com](https://developer.riotgames.com). Development keys expire every 24 hours.
2. `cp .env.example .env` and set `RIOT_API_KEY`. `.env` is git-ignored; never commit it.
3. Crawl, then build:

```bash
npm run crawl-soloq                                  # NA, Diamond+, up to 1000 new matches
npm run crawl-soloq -- --region euw --max-matches 5000
npm run stats-soloq -- --region euw                  # → generated/stats-soloq-euw1.json
```

Run `npm run crawl-soloq -- --help` for all options. Crawls can be stopped and resumed at any time. With a development key expect about 2,000 matches an hour. The game doesn't read the solo queue file yet. See [docs/data.md](docs/data.md#source-2-riot-api-ranked-solo-queue-diamond).

## How a game works

Ban and pick in pro draft order (no lanes during the draft), then a 60-second trading phase to swap champions between lanes, then the result. Full rules: [docs/game-rules.md](docs/game-rules.md).

## How the stats work

See [docs/data.md](docs/data.md) for where the data comes from (GRID), how `generated/stats.json` is built, and how win rates, draft scores and win chances are calculated.

## Data license

Never commit GRID data or anything built from it (`generated/`, `stats.json`, caches, databases). Run `npm run check-data` before pushing. See [CLAUDE.md](CLAUDE.md).
