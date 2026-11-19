# Draft VS

A League of Legends draft mini game for the Sky's The Limit 2026 hackathon booth. Draft against an AI or a friend. Each draft is scored using real pro-match win rates, matchups and synergies, then a short simulated game plays out. The leaderboard is stored on the booth machine and works with no Wi-Fi.

## Setup

The GRID data repo must sit **next to** this one, not inside it:

```
c9 hackathon/
├── stl-hackathon-2026-grid-starter/   ← licensed data (never commit)
└── draft-vs/                          ← this repo
```

```bash
npm install
npm run stats      # writes generated/stats.json (git-ignored)
npm run dev        # http://localhost:5173
```

To point at the data somewhere else, set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter`.

## Booth mode

```bash
npm run build && npm run preview   # http://localhost:4173, fully offline
```

Open it full-screen in a kiosk browser. Shift-click the "Leaderboard" title to export the board as CSV or reset it.

## How the stats work

See [docs/data.md](docs/data.md) for where the data comes from (GRID), how `generated/stats.json` is built, and how win rates, draft scores and win chances are calculated.

## Data license

Never commit GRID data or anything built from it (`generated/`, `stats.json`, caches, databases). Run `npm run check-data` before pushing. See [CLAUDE.md](CLAUDE.md).
