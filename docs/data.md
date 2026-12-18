# Data and stats

How Draft VS gets its numbers: where the data comes from, how `stats.json` is built, and how the game turns it into win rates, draft scores and win chances.

> **License:** all match data comes from GRID and is licensed for this hackathon only. Never commit the raw data or anything it could be rebuilt from. The transformed `stats.json` and `positions.json` are the one exception, allowed by the organizers; see [What may be committed](#what-may-be-committed) and [CLAUDE.md](../CLAUDE.md#-data-license-rules-most-important).

## What may be committed

The organizers confirmed on Discord that results which are transformed and aggregated enough may be committed, as long as they aren't the original files and the original can't be rebuilt from them. The license's own test agrees: a derived dataset counts as licensed Data only if it "still contains or allows reconstruction of" the original (license section 1). The repo is private and shared only with the team (license section 4a).

| File | Committed? | Why |
|---|---|---|
| `generated/stats.json` | **Yes** | Counts per champion, patch, lane, pair and team. No per-game rows, players or timelines. |
| `generated/positions.json` | **Yes** | Pooled positions, death spots and map coordinates, plus `tracks`: 24 paths per side and lane, one point a minute, with no game, series, player or team attached. The team decided `tracks` also fall under the ruling. |
| `generated/cache/` (`draft-*`, `pos-*`) | No | One file per series, such as the exact draft of every game: the source reformatted. |
| GRID event files, `meta/*.csv` copies, databases | No | Raw data. |
| `apps/booth/dist/` | No | Build output. It also contains `stats.json`; it's served only by the hosted app's container. |
| `generated/icons/` | **Yes** | Riot's public Data Dragon and CommunityDragon art (champion squares, splash art, lane icons, minimap) and `ddragon.json`. Not GRID data, so the ruling isn't needed; covered by Riot's policies for free fan projects. About 24 MB. |
| `generated/stats-soloq-{platform}.json` | **Yes** | Solo queue stats: aggregated counts from the Riot API (no players, match ids or per-game rows), not GRID data, so the ruling isn't needed. Committed so every clone's offline build has them (owner's call, 2026-12-18); the same data is public on the Firebase data site. |
| `generated/soloq/` (the crawl) | No | Riot API match data, one record per game, and player ids. |

Any new output must pass the same test and be added explicitly to `.gitignore`'s exceptions and to `ALLOWED` in [`scripts/check-no-data.sh`](../scripts/check-no-data.sh). Derived stats are committed and served by the hosted app's container; they are never uploaded anywhere else.

## At a glance

```
GRID data repo (sibling folder)          draft-vs
──────────────────────────────           ─────────────────────────────────────────────
meta/games.csv      ┐                    packages/pipeline      generated/stats.json
meta/rosters.csv    ├──  npm run stats ─►  build-stats.ts  ────►  (counts only, ~3.5 MB)
meta/characters.csv │                      lanes.ts                     │
lol/events_*.zst    ┘                      zstd-lines.ts                │
                                                                       ▼
                                         apps/booth  ── fetch /stats.json ─► StatsIndex
                                                                              (packages/shared)
                                                                              win rates, scores,
                                                                              AI, simulation
```

1. **Build time** (`npm run stats`): read GRID files, count games and wins, write `generated/stats.json`.
2. **Run time** (the game): load `stats.json` once, then do all smoothing, patch weighting and scoring in the browser.

## Sources

There are **two sources**, chosen per game on the start screen: **GRID** pro matches (Pro draft, below) and ranked solo queue from the Riot API (Solo queue draft, see [Source 2](#source-2-riot-api-ranked-solo-queue-diamond)). They are never mixed.

GRID comes from the hackathon data repo [`stl-hackathon-2026-grid-starter`](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter). The pipeline reads it in place and never copies it.

**Getting it:** follow the data repo's [Quick start](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start) and clone it next to this repo. Only the `lol/` and `meta/` folders are needed, so a sparse checkout (`git sparse-checkout set lol meta`) works. See [README → Setup](../README.md#setup).

| File in the data repo | What we take from it |
|---|---|
| `meta/games.csv` | One row per game: `game_id`, `series_id`, `patch`, `finished`, `winner_team_id`, both teams and their sides |
| `meta/rosters.csv` | One row per player per game: `team_id`, `side`, `player_id`, `character_id` |
| `meta/characters.csv` | Champion names for `character_id` |
| `lol/events_{seriesId}_grid.jsonl.zst` | Bans and pick order only. Taken from the last full game snapshot (`seriesState.games[].draftActions`) |

**Location:** the `STL_DATA_DIR` environment variable, defaulting to `../stl-hackathon-2026-grid-starter` next to this repo. The data repo is only needed to *build* stats; the game runs from `stats.json` alone (see [What needs the data repo](#what-needs-the-data-repo)).

**Coverage:** pro League of Legends from LCK, LEC, LTA North and South, and LCS, 2025–2026. After filtering, that's **1,720 games, 155 champions and 28 patches**.

Kill timing is used for the simulated game (see Simulation below). Not used yet, but available in the event files: gold and net worth over time, objectives (drakes, Baron, towers), items and positions. These are the planned inputs for a data-driven simulation.

## Building `stats.json`

Code: [`packages/pipeline/src/build-stats.ts`](../packages/pipeline/src/build-stats.ts).

```bash
npm run stats                 # full build (~1 min first run, a few seconds after)
npm run stats -- --meta-only  # skip the event files: no bans or first picks, takes seconds
```

### 1. Pick the games

From `meta/games.csv`, keep League games that are `finished`, have a `patch` and have a winner. Then drop any game where a team doesn't have exactly 5 roster rows (17 team-games), or where both teams have the same side.

Using `meta/games.csv` as the list of games also drops restarted or abandoned maps automatically. Those are rolled back in the feed and don't appear in the metadata.

### 2. Work out lanes

**The data has no lane column, and roster row order can't be trusted.** It matches top, jungle, mid, bot, support in early-2025 events, but from mid-2025 on, 45–100% of teams per event list players in another order. Code: [`lanes.ts`](../packages/pipeline/src/lanes.ts).

1. Start by assuming row order is lane order.
2. Count how often each champion and each player appears in each lane.
3. For every team in every game, try all 120 ways to assign its 5 players to the 5 lanes. Keep the one that maximises
   `Σ log P(lane | champion) + log P(lane | player)` (with Laplace smoothing).
4. Recount from the new assignments and repeat until nothing changes. This takes about 5 passes.

Players almost always stick to one role, so the player term locks in quickly. Spot checks give sensible results: Nami and Alistar are support only, Lucian and Ashe are bot, Rumble is top.

### 3. Count results from `meta/`

All values are raw **counts** (`games`, `wins`), stored per patch:

| Table | One row per | Fields |
|---|---|---|
| `champLane` | champion × patch × lane | `games`, `wins` |
| `laneMatchups` | lane × champion pair × patch (opposite teams, same lane) | `games`, `aWins` (pair stored with `a < b`) |
| `synergy` | champion pair × patch (same team) | `games`, `wins` |
| `sides` | blue / red | `games`, `wins` |
| `gamesByPatch` | patch | game count |

### 4. Bans and first picks from the event files

For each series, [`zstd-lines.ts`](../packages/pipeline/src/zstd-lines.ts) streams the `.zst` file line by line. It uses Node's built-in zstd on Node 22.15+ and the `fzstd` library otherwise. The script keeps only the **last line that contains a game snapshot** and parses just that line. That snapshot lists every played game's `draftActions` in order (`type` ban or pick, plus the champion).

From those it counts, per champion per patch, how many games it was banned in (`bans`) and how often it was the draft's first pick (`firstPicks`).

Each series' extract is cached in `generated/cache/draft-{seriesId}.json` (git-ignored, never committed), so reruns skip files already processed. If the data repo changes, delete the cache files for the affected series, or the whole `cache/` folder.

### 5. Output

`generated/stats.json`, typed as `StatsFile` in [`packages/shared/src/types.ts`](../packages/shared/src/types.ts). Current size:

| Field | Rows |
|---|---:|
| `champions` (id, name) | 155 |
| `patches` (oldest → newest) | 28 |
| `champLane` | 2,599 |
| `laneMatchups` | 4,956 |
| `synergy` | 20,577 |
| `draft` (bans, firstPicks) | 2,458 |
| `teams` (id, name, games, wins) | 45 |
| `teamChamps` (team × champion: games, wins with it; vsGames, vsWins against it) | 4,145 |

About 3.5 MB on disk and about 270 KB gzipped. Champions are keyed by GRID `character_id`, not by name.

**Why store counts and not win rates?** Smoothing, patch windows and weights can then be tuned in the game code without rebuilding the stats.

## Turning counts into numbers (run time)

Code: `StatsIndex` in [`packages/shared/src/stats.ts`](../packages/shared/src/stats.ts). One index is built per game with `seasonIndex(stats)`. That takes about 30k rows, so it's instant.

### Season window

Every draft is scored on the **latest season** in the stats file: all its patches together, each counting fully (`latestSeason`, `seasonIndex`). Today that's the 2026 season, the 14 patches 16.1–16.17 with 450 games. A season is a patch's major version (15.x = 2025, 16.x = 2026).

| Patches | latest season (16.x) | earlier seasons (15.x) |
|---|---:|---:|
| Weight for champion stats and bans | 1 | 0 |
| Weight for matchups and synergy | 1 | 0.3 |

Matchups and synergy are pairs, so they're much sparser. They also draw on earlier seasons at weight 0.3. Earlier seasons also feed the champion win rate's baseline (below), team records and role history.

**Why one season and not a random patch** (owner's call, 2026-12-17). Until then each draft rolled one of the 21 patches with 30+ games and blended it with the 4 before it (weights 1, 0.6, 0.36, 0.22, 0.13; `new StatsIndex(stats, patch)` still does this). Measured on the real stats:

- Players had no way to know what the patch was for.
- It made the leaderboard partly luck: the same drafter (hard AI as Cloud9, same opponents) averaged 106 on the stingiest patch and 119 on the most generous.
- The newest patch alone is too thin (about 51 weighted games in its window); the whole season has a median of 36 games per common champion-lane.

What it costs: less variety (in 300 AI drafts Cloud9's side picked 22 different champions, against 50 with random patches), and scores about 9 points higher, so leaderboard rows from before the change aren't comparable. Those rows keep their single patch and show it ("Patch 15.8"); new rows hold "16.x" and show "2026 season" (`patchLabel`).

**Lane matchups also count solo queue** (Pro draft): `laneMatchups` from `stats-soloq-na1.json` are added on top, all patches alike, each solo queue game counting as half a pro game (`SOLOQ_WEIGHT`, `StatsIndex.withSoloq`). That covers about three times as many lane matchups as pro play alone, and feeds the draft score's Lane matchups, the AI, the hover line, counters and the trading face-off. Counters' "plays this lane" check (10 games) counts solo queue lane games the same way. Solo queue also fills in the champion win rate's baseline and the roles of champions pros barely play (above); synergy, team records and side stay pro-only. Changing this moves scores, so older leaderboard rows were scored on pro matchups only.

### Champion win rate (two-level smoothing)

Small samples would otherwise produce fake stars, such as a champion going 5–0 in a lane on one patch. Each win rate is pulled toward a more reliable baseline:

```
base      = (soloqWins×½ + 0.5 × 100) / (soloqGames×½ + 100)  solo queue, this lane → pulled toward 50% (50% without it)
prior     = (allWins + base × 100) / (allGames + 100)        all pro patches, this lane → pulled toward base
winRate   = (windowWins + prior × 40) / (windowGames + 40)    season → pulled toward prior
```

A champion needs a lot of games to move far from its long-run rate, and that long-run rate needs a lot of pro games to move far from the baseline. In a Pro draft the baseline is the champion's Diamond+ solo queue rate, each solo queue game counting half a pro game (`SOLOQ_WEIGHT`, `StatsIndex.withSoloq`; owner's call, 2026-12-17), so it only shows where pro games are few: a champion pros never play gets its (heavily smoothed) solo queue rate instead of a flat 50%.

### Matchups and synergy

`(wins + 0.5 × 30) / (games + 30)` over the weighted window. Pairs with no data come out at exactly 50%. Matchups are mirrored, so A vs B and B vs A always add up to 100%.

### Pick rate, ban rate, role history

- **Pick rate:** weighted games played ÷ weighted games in the window.
- **Ban rate:** weighted bans ÷ weighted games in the window.
- **Role history (`roleGames`):** a champion's games in a lane across *all* patches. Used for auto lane assignment, the off-role penalty, and keeping the AI to real roles (at least 10 games). A champion with fewer than 10 pro games (`ROLE_FALLBACK_GAMES`) also counts its solo queue games at half weight, so it still has real roles.
- **Champion pool:** every champion is draftable in a Pro draft: first those with pro games or bans in the window, most played first, then every other champion with solo queue games (by those). Cards of champions with no pro picks in the window say "Few pro games", and the hover line says how many pro games there are ("No pro games", "Only 3 pro games") and drops pick and ban rates that round to 0%, so it stays on one line. Solo queue champions the pipeline couldn't match to a GRID id (`riot-{key}`) are matched to a pro champion of the same name when there is one, so none is listed twice. The AI still drafts from the most-played champions, so in practice it never takes these.

All of these settings are in `DEFAULT_STATS_OPTIONS`.

## Draft score and win chance

Code: [`packages/shared/src/scoring.ts`](../packages/shared/src/scoring.ts). Settings: `DEFAULT_WEIGHTS`.

Points are `(winRate − 50%) × 100`, so a 53% win rate is worth +3 points. Each side's score:

| Component | How it's calculated | Weight |
|---|---|---:|
| Champion strength | Σ over 5 lanes of points(champion's win rate in that lane), minus **4** for each champion with fewer than 10 all-time games in that lane | 1 |
| Lane matchups | Σ over lanes where both sides have picked: points(my champion vs theirs) | 1 |
| Team synergy | Σ over the 10 teammate pairs: points(pair win rate) | 0.3 |
| Side advantage | Half the side's edge in points. Without a pro team (Solo queue): ± points(blue side win rate) × 0.5; blue wins 53.0%, so +1.5 for blue and −1.5 for red. With a pro team: the team's win rate on its side minus its overall win rate, pulled toward that general edge (k = 20 games, `sideEdge` in `stats.ts`), × 100 × 0.5. Cloud9 Kia is 50–19 on blue and 39–33 on red (63.1% overall), so about +4.0 on blue and −3.8 on red. Each team's number comes from its own record only; the other team's side record is in the other team's score, so the gap between the two scores reflects both (the tooltip says so, with the other team's value) | 1 |
| Team history (Pro draft only) | Σ over the enemy's picks: points(your team's record against that champion, pulled toward 50% with k = 20) | 0.5 |
| **Draft score** | **50 + the sum of the above** | |

**Pro draft teams.** When a side plays as a pro team, Champion strength uses that team's win rate with each champion instead of the general one: `(teamWins + generalWinRate × 20) / (teamGames + 20)`, all patches. Team records come from `meta/games.csv` + `meta/rosters.csv` (`teamChamps` in `stats.json`). Code: `teamWinRate`, `teamVsRate` in `StatsIndex`, weight `teamHistory` and option `teamSmoothingK`.

Partial drafts score fine (empty lanes count 0), which is how the live score updates during the draft.

**Win chance:** `P(blue wins) = 1 / (1 + e^(−(blueScore − redScore) / 20))`. A 20-point lead is about 73%.

> **Calibration status:** these weights have only been tuned by having the AI levels play each other (hard beats normal about 65%, normal beats easy about 91%). They have **not** been checked against real pro drafts yet. Until then, treat the win percentages as illustrative.

## Where else the stats are used

- **Lanes during the draft**: picks have no lane until the [trading phase](game-rules.md#2-trading-phase-flex-swaps). For scoring, each team's champions are fitted to lanes by maximising Σ log P(lane | champion) from pro role history ([`lanes.ts`](../packages/shared/src/lanes.ts)).
- **Suggested bans** ([`recommend.ts`](../packages/shared/src/recommend.ts)): for each available champion, add it to the enemy's picks (lanes re-fitted) and measure the change in the enemy's score lead, including team history in Pro draft, then multiply by its **open-role share** and its **pick likelihood** (`pickLikelihood`): 1 for a champion the enemy team has played 5+ times (0.6 after one game), otherwise its pro pick rate + ban rate on these patches ÷ 20% (`BAN_PRESENCE_FULL`), capped at 1; the higher of the two. Without it, a strong champion the team never plays (KT Rolster and Lee Sin) topped the list.
- **Open-role share** (`openRoleShare` in [`ai.ts`](../packages/shared/src/ai.ts)): the share of a champion's pro games played in roles the enemy still has to fill (their picks' lanes come from the hidden lane fit). A bot-only champion is 0 once the enemy has its bot laner, a mid/top flex pick counts by how often it plays the open role, and a champion with no role history counts as 1. AI bans (all levels), suggested bans and the "ban these" comfort list (shown as "role filled") all use it, so nobody wastes a ban on a role that's already taken. The Best bans panel lists up to six with a positive swing. Takes a few milliseconds.
- **Strongest pick** (`strongestPicks` in [`recommend.ts`](../packages/shared/src/recommend.ts)): the same measurement for your own side: add each available champion to your picks (lanes re-fitted) and take the biggest gain in your score lead. It heads Good picks right now ([`panels.ts`](../packages/shared/src/panels.ts)), followed by lane answers to the enemy's latest picks, best partners and comfort picks.
- **AI trades** ([`trading.ts`](../packages/shared/src/trading.ts)) try all 120 lane arrangements of the AI's five champions and keep the best (own score for Normal, score gap for Hard).
- **AI** ([`ai.ts`](../packages/shared/src/ai.ts)) chooses from the 40 most-played available champions (plus its pro team's comfort picks). In the game it always uses its strongest logic: pick whatever most improves the score *gap* (so it also counters you), ban what the enemy wants most in its open roles, and trade lanes for the best gap. Game difficulty only changes how much help the player gets (see [game rules](game-rules.md)). The code still has two weaker levels: `easy` (random, weighted by pick and ban rate), used to auto-pick when a player's timer runs out, and `normal` (best own score, with noise), used in tests.
- **Simulation** ([`sim.ts`](../packages/shared/src/sim.ts)) plays out the win chance with a seeded roll:
  - **Who wins:** drawn first with exactly the draft's win chance, so a 60% draft wins 60% of simulated games (the old version snowballed: 60% won about 75%). The winner then takes each exchange with 55% plus 0.6 × its edge over 50% (a 73% favourite takes 69%), nudged by the gold lead, so the loser still gets plays, comebacks and upsets.
  - **Fights** follow real pro games (`tempo` in `stats.json`, from the positions pass over the event files): each minute draws how many fights start from the real rate at that minute (about 0.13 a minute at 2:00, 0.45 from 15:00), and each fight's result from how real fights ended (deaths no more than 20 s apart are one fight: 48% are 1–0 pick-offs, then 2–0, 1–1 trades, 2–1, up to 5–1 teamfights). Real games average 27.9 kills in 12 fights; the sim about 26 (no fights during the final push). A kill is worth 0.3k gold.
  - **Game length** is drawn from real game lengths (20–45 minutes; about 33 on average, real 33).
  - **Objectives and towers** come from real timings (`tempo.objectives`, from the feed's `slay…` and tower events): for each of Void Grubs, Drakes, Herald, Baron, Elder and towers, the 1st, 2nd, … take happens as often as in real games that had the one before, at a minute drawn from when it really happened, after the previous one plus its respawn (5 min for Drakes, 6 for Baron and Elder). Real games: first Drake at 7, Grubs 8, first tower 15, Herald 16, Baron 26, Elder 35 (9%); 4.6 Drakes and 11.9 towers a game. A take that would land after this game's end doesn't happen, so the sim has a little fewer (3.75 Drakes, 0.74 Barons). Towers count each tower once (two event types report it); grubs within a minute and other repeats within 30 s are one take. Who takes each still follows the draft (see Who wins). Without these stats the old fixed script is used.
  - Not yet: anything that depends on the draft itself (an early-game comp fighting more early, a scaling comp going longer). Planned: champion gold curves from the event files.
  - `tempo` holds only counts per minute, fight-result counts and objective minute histograms pooled over all games: no game, team or player.
- **Usual role** (`StatsIndex.mainRole`): the lane with the most pro games for a champion across all patches, and its share. Used for the champion list's role filter and the card tooltip.
- **Champion cards** show the windowed win rate, pick rate, a ▲/▼ matchup hint against the enemy already in that lane, and a "low data" tag when a champion has fewer than 10 weighted games.

## What needs the data repo

| Command | Needs the data repo? | Needs `generated/stats.json`? |
|---|---|---|
| `npm run stats` | **Yes.** It stops with `GRID data not found … Set STL_DATA_DIR` and leaves the existing file untouched | no (it creates it) |
| `npm run dev` | no | **yes** |
| `npm run build` / `preview` | no | **yes** (copied into `dist/`) |
| `npm test` | no | no (uses made-up data) |

`generated/stats.json` is committed, so `dev`, `build` and the [Dockerfile](../Dockerfile) work on a fresh clone. The booth machine only needs the built `apps/booth/dist/` folder.

## Source 2: Riot API, ranked solo queue (Diamond+)

An optional second dataset, built separately so it never mixes with the GRID numbers. Players pick it on the start screen as **Solo queue draft**. The output has the same `StatsFile` shape, with `source: "soloq"`, so all scoring code works on it unchanged. The Vite plugin serves `generated/stats-soloq-{SOLOQ_PLATFORM}.json` (default `na1`) as `/stats-soloq.json` and copies it into the build; if it's missing, the option is disabled.

### What it collects

- **Queue:** ranked solo/duo only (queue 420). Other queues, remakes (under 5 minutes or early surrender) and games with missing positions are skipped.
- **Rank:** games played by Diamond, Master, Grandmaster and Challenger players. The crawler never requests anything below Diamond. Opponents are matched by MMR, so a few of them may be Emerald.
- **Region:** one platform per run, NA by default (`--region euw`, `kr`, `br` and so on).
- **Time:** games from the last 14 days by default (`--days`).

### How the crawl works

Code: [`packages/pipeline/src/riot/crawl.ts`](../packages/pipeline/src/riot/crawl.ts).

1. **Players** (`league-v4` on the platform host, e.g. `na1`): the Challenger, Grandmaster and Master ladders, plus the first page of each Diamond division (I–IV, about 205 players per page; `--diamond-pages` reads more).
2. **Match ids** (`match-v5` on the regional host, e.g. `americas`): up to 20 recent ranked solo games per player (`--per-player`). Players are shuffled so tiers mix; on later runs never-crawled players go first, then the least recently crawled, asking only for games since their last crawl.
3. **Matches** (`match-v5`): each new match is downloaded once and reduced to a slim record: patch, winner, both teams' champions in lane order (from Riot's `teamPosition`, so no lane inference is needed), and bans.

Files in `generated/soloq/{platform}/` (git-ignored):

| File | Contents |
|---|---|
| `matches.jsonl` | One slim match per line, appended as it goes |
| `skipped.txt` | Match ids skipped, with the reason, so they're never fetched again |
| `players.json` | Diamond+ players found, their tier, and when they were last crawled |

You can stop a crawl at any time and rerun it; nothing already saved is downloaded again.

**Rate limits:** the client starts at the development-key limits (20 requests a second, 100 every 2 minutes), stays 10% under them, and switches to whatever the API reports, so a personal or production key speeds up on its own. 429 responses wait for `Retry-After`. A development key gives about 2,000 matches an hour.

### Building `stats-soloq-{platform}.json`

`npm run stats-soloq -- --region na` reads `matches.jsonl`, maps champions, counts with the same code as GRID ([`counts.ts`](../packages/pipeline/src/counts.ts)) and writes `generated/stats-soloq-na1.json`. No API key needed.

- **Champion ids:** Riot numeric ids are mapped to GRID `character_id`s by name, using [Data Dragon](https://ddragon.leagueoflegends.com/api/versions.json) (public, cached in `generated/soloq/ddragon-champions.json`) and the data repo's `meta/characters.csv`. Champions never played in the GRID games keep an id of `riot-{key}`.
- **Bans:** counted once per game per champion. `firstPicks` is always 0: solo queue match data has no pick order.
- **`sourceInfo`** records the platform, tiers, match count, date range and Data Dragon version.

### Publishing (Firebase Hosting data site)

Live: Firebase project `c9-hackathon`, data site https://c9-hackathon-data.web.app/soloq/manifest.json (NA, 1,000 games, published 2026-11-19).

Code: [`publish-soloq.ts`](../packages/pipeline/src/publish-soloq.ts), config in [`firebase.json`](../firebase.json).

```
generated/stats-soloq-na1.json ──npm run publish-soloq──► generated/publish/soloq/          ──firebase deploy──► https://<project>-data.web.app/soloq/
                                                            manifest.json                                       manifest.json         (no-cache)
                                                            stats-soloq-na1-<version>.json                      stats-soloq-na1-…json (cached 1 year)
```

- The "data" site is a second Firebase Hosting site in the same project, separate from the app, so new data never needs an app deploy. It only serves the files in `generated/publish/` (git-ignored).
- The script refuses anything that isn't solo queue stats: a stats file with `source` other than `"soloq"`, any team data, or any extra file in the folder (for example `stats.json`, `matches.jsonl`, icons).
- `manifest.json` lists the current file for every published region (regions are merged, older versions of a region are deleted). The stats file name includes its build time, so browsers can cache it forever and still see new data via the manifest.
- Responses allow any origin (CORS), so the app can be hosted anywhere, and carry `noindex`.
- The app ([`lib/stats.ts`](../apps/booth/src/lib/stats.ts)) loads `VITE_SOLOQ_URL` + `manifest.json`, then the region's file (`VITE_SOLOQ_REGION`, default `na1`), with a 5-second timeout. On any failure it uses the bundled `/stats-soloq.json`; without either, Pro draft lane matchups use pro games only (and the Solo queue option, when switched on, is disabled). It loads them whether Solo queue mode is on or not, because Pro draft lane matchups use them. `scripts/deploy-cloud-run.sh` builds with `VITE_SOLOQ_URL=https://c9-hackathon-data.web.app/soloq/` by default, so a new `npm run publish-soloq` reaches the hosted app without a redeploy.
- Why Hosting and not Firestore or Cloud Storage: the app needs the whole file at once (Firestore documents max out at 1 MB and are billed per read), and Cloud Storage needs the paid Blaze plan. Hosting is free and served from a CDN.

### Terms

Riot API data is covered by the [Riot Developer Policies](https://developer.riotgames.com/policies/general), not the GRID license. A development key is for building only; register the project before showing it publicly. Riot's "isn't endorsed by Riot Games" notice is shown in the footer of every screen and in the in-app "ⓘ Data" panel ([`DataInfo.tsx`](../apps/booth/src/components/DataInfo.tsx)), which also tells players in a few lines which data is used. Keep `RIOT_API_KEY` in `.env` only.

## Champion icons (Data Dragon)

Not stats, but also external data: the official champion squares from Riot's [Data Dragon](https://ddragon.leagueoflegends.com/api/versions.json) (public, no key). Code: [`icons.ts`](../packages/pipeline/src/icons.ts).

- Splash art for the draft banners: Data Dragon's "centered" art (`cdn/img/champion/centered/{id}_0.jpg`, framed on the champion; the regular splash if a champion has none), saved as `generated/icons/splash/{championId}.jpg`. About 18 MB for 174 champions; downloaded by the same `npm run icons` and bundled into `dist/icons/splash/`.
- Lane icons: Riot's five position icons, from [CommunityDragon](https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-clash/global/default/assets/images/position-selector/positions/), saved as `generated/icons/lane-{lane}.png` and shown in white.
- `npm run icons` (and the end of `npm run stats`) takes every champion in `generated/stats*.json`, finds its Data Dragon id by name (for example Wukong is `MonkeyKing`), and downloads `cdn/{version}/img/champion/{id}.png` to `generated/icons/{championId}.png`. All 155 GRID champions match; about 4.5 MB.
- Icons already on disk are skipped, so reruns are instant and work offline. If Data Dragon can't be reached, the step is skipped with a message and the app shows initials.
- The Vite plugin serves `/icons/…` in dev and copies the files into `dist/icons/`, so the booth never needs the internet.
- Icons are Riot's artwork, used under Riot's policies for free fan projects. `generated/icons/` is committed (about 24 MB), so a fresh clone has them without downloading.

## Minimap simulation (positions.json)

The result screen of a **Pro draft** shows the simulated game on a Summoner's Rift minimap. The movement comes from GRID game snapshots; the game itself is still made up from the draft.

- **Build** (part of the full `npm run stats`, code: [`positions.ts`](../packages/pipeline/src/positions.ts)): streams every snapshot of every series feed. Every 20 seconds of game time it records each player's position, keyed by side, lane (from the stats build's lane inference, looked up by player id) and minute. It also records where champions die (alive → dead), and the positions of all 30 towers, inhibitors and nexuses and the objective pits (drake, Baron/Herald/Void Grubs). The first run reads all 744 feeds in about 90 seconds; each series is cached in `generated/cache/pos-{seriesId}.json`.
- **Output:** `generated/positions.json` (about 240 KB). It may be committed (see [What may be committed](#what-may-be-committed)):
  - `tracks`: 24 whole-game paths per side and lane (one real player's position each minute), so a simulated champion follows one coherent path, including the lane swaps common in 2025 pro play.
  - `roles`: 24 sample positions per side, lane and minute (fallback), from about 1.45 million samples.
  - `deaths`: sample death spots per minute (where fights happen), from about 48,000 deaths.
  - `structures` and `objectives`: map positions.
- **Map image:** Riot's map 11 minimap from Data Dragon, downloaded by `npm run icons` to `generated/icons/map11.png`. Coordinates are Riot map units, mapped onto the image with Data Dragon's map frame (−120 to 14,870 / 14,980).
- **Playback** ([`minimap.ts`](../packages/shared/src/minimap.ts)): after each sim event, champions move to their track's position at that minute. The event's champions gather where it happens: a death spot for kills (the victim is shown dead), the pit for objectives (with the enemy jungler contesting), the tower or base for pushes. Destroyed structures grey out. Sim events now carry the killer, victim, objective and structures (`SimEvent.kind`, `killer`, `victim`, `structures`).
- Solo queue drafts keep the text-only simulation (no position data).

## Team logos

GRID has no team logos (team metadata and feeds only carry ids and names), so they come from Leaguepedia. The logo images **are committed** in `team-logos/` (see [its README](../team-logos/README.md) for source and attribution). Only `team-logos/SOURCES.tsv` stays local, because it lists GRID team names.

- `npm run team-logos` downloads missing logos from [Leaguepedia](https://lol.fandom.com) (public wiki API, no key) into `team-logos/{team_id}.png`. It maps each GRID team name to a Leaguepedia team page through Leaguepedia's redirect table, dropping sponsor words if needed ("Cloud9 Kia" → Cloud9, "DN FREECS" → DN SOOPers), then takes that page's logo at 128 px. Code: [`team-logos.ts`](../packages/pipeline/src/team-logos.ts). Rerun it when new teams appear in the data.
- Leaguepedia rate-limits anonymous use, so the script paces itself and waits when limited; a full run takes a few minutes. Existing files are never overwritten, so hand-made overrides (such as an official Cloud9 logo) win; delete a file to re-download it.
- Teams Leaguepedia has no logo for keep the monogram. Team ids are in the data repo's `meta/teams.csv` (Cloud9 Kia is `47351`).
- The Vite plugin serves them at `/team-logos/…` in dev and copies them into `dist/team-logos/`, so the booth stays offline.
- `TeamLogo` ([`TeamLogo.tsx`](../apps/booth/src/components/TeamLogo.tsx)) shows the logo next to team names on the start screen, draft panels, result header and leaderboard. Without a file it shows a monogram badge (C9, G2, T1, HL, 100…).
- Not used: the LoL Esports API (lolesports.com's backend) only works with lolesports.com's own website key, which isn't ours to use.

## Adding another data source later

Stats from any new source (for example solo-queue or other leagues) should:

1. Map champions onto the same GRID `character_id`s.
2. Produce **counts** in the same row shapes (`champLane`, `laneMatchups`, `synergy`, `draft`), so `StatsIndex` needs no changes. Keep a `source` field, or a separate file, if sources need to be weighted differently.
3. Get an entry in the [Sources](#sources) table above, with its license terms.
