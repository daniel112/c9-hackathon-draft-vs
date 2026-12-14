# CLAUDE.md — Draft VS

Booth mini game for the Sky's The Limit 2026 (Cloud9 x JetBrains) hackathon. A player drafts League of Legends champions against an AI or a friend. Each draft is scored from pro-match stats (GRID data), a short simulated game plays out, and the best draft score goes on a local leaderboard.

## 🚫 Data license rules (most important)

The GRID data is licensed **only for building this hackathon project, during the hackathon**. No redistribution and no commercial use.

- **Never commit the raw data or anything from which it could be rebuilt.** That includes `.zst`, `.jsonl`, copies of `meta/*.csv`, the per-series caches in `generated/cache/`, SQLite/DuckDB files, and any per-game or per-series extract. `.gitignore` and `check-data` cover these; don't weaken them.
- **Exception, allowed by the organizers (Discord ruling):** aggregated, transformed results that don't contain the original files and can't be used to rebuild them may be committed to this (private) repo. Today that is exactly two files:
  - `generated/stats.json`: counts per champion, patch, lane, pair and team. No per-game rows, players or timelines.
  - `generated/positions.json`: pooled `roles` and `deaths`, map `structures` and `objectives`, and `tracks` (24 whole-game paths per side and lane, sampled once a minute with no game, player or team attached). The team decided to include `tracks` under the same ruling.
- **Also committed: `generated/icons/`** (champion squares, splash art, lane icons, the minimap image and `ddragon.json`). It's Riot's public Data Dragon/CommunityDragon art, not GRID data, used under Riot's policies for free fan projects. It's about 24 MB.
  Any new committed GRID output must be transformed from the original (aggregated or heavily sampled, no game, series or player ids, original files not rebuildable) and be added to `.gitignore`'s exceptions and `check-data`'s `ALLOWED` explicitly.
- Never `git add -A` / `git add .` blindly. Check `git diff --cached --name-only` and run `npm run check-data` before every commit. If data was committed, stop and tell the user instead of pushing.
- The data lives in a sibling clone, `../stl-hackathon-2026-grid-starter`, overridden by the `STL_DATA_DIR` env var. Never copy it into this repo. Source and clone steps: https://github.com/cloud9esports/stl-hackathon-2026-grid-starter#quick-start (only `lol/` and `meta/` are needed; see README → Setup).
- These committed aggregates may also be served by the hosted app (the public Cloud Run container, decided 2026-12-09). Never upload them to Firebase or any other store, and never let raw data or per-game extracts leave the machine.
- Code, screenshots and aggregate results in docs/slides are fine to commit.

## Product requirements

- **Booth ready:** runs full-screen in a kiosk browser on one laptop, **fully offline** (no Wi-Fi).
- **Easy onboarding:** nickname, then pick a mode, then you're drafting within ~10 s. Hints on every champion card.
- **High replayability:** random patch and side per run, AI difficulties, daily challenge (planned), badges (planned).
- **Clear loop:** Start → Draft (~2–3 min, timed picks) → Result + sim (~30 s) → Leaderboard → back to Start (by the player; no idle timeout).
- **Extra:** live local leaderboard stored on the device (IndexedDB via Dexie). Optional later: a SQLite server for a second screen, and a Firestore mirror of leaderboard rows only.

## Architecture (TypeScript end to end)

```
packages/shared/    Pure logic, no UI, no Node APIs: types, draft order, stats index, scoring, AI, sim, seeded RNG
packages/pipeline/  Node script: reads GRID data → writes generated/stats.json (counts, not rates)
apps/booth/         Vite + React app. Fetches /stats.json (served from generated/), Dexie leaderboard
generated/          Pipeline output + per-series cache. Git-ignored except stats.json, positions.json and icons/
```

- Shared code is consumed as TypeScript source (`exports` points at `src/index.ts`); no build step for packages.
- Keep `packages/shared` free of DOM and Node imports so it runs in the browser, the pipeline and Vitest.

### Booth UI (apps/booth)

- **shadcn/ui** (style `radix-nova`, Tailwind v4, lucide icons, Geist font bundled from npm so it works offline). Components live in `src/components/ui/` and are ours to edit. Add more with `npx shadcn@4.23.0 add <name>` from `apps/booth`, then pin any new dependency to an exact version.
- **Cloud9 palette** in `src/index.css`: C9 Blue `#00aeef` (primary), White `#ffffff`, Grey `#b3b3b3` (muted text), Black `#000000` (background; cards are black with a little white mixed in). Dark only (`<html class="dark">`). Use the tokens (`bg-primary`, `text-muted-foreground`, `text-blue-side`, `text-red-side`, `text-good`, `text-bad`), never raw hex in components. Red side, good/bad hints and the MVP (gold `mvp`) / ACE (purple `ace`) awards are the only off-palette colours, because League needs them.
- **UI rulebook**: follow the `refactoring-ui` skill for every UI change. Three house rules sit on top of it: (1) selection, hovered-for-action and "your turn" states are white (`text-selection`, `bg-selection`, `border-selection`); (2) `blue-side` / `red-side` colours mean the two teams and nothing else; (3) no text under 14 px on play screens (16 px for anything read during a timed turn), except inside the Data panel and the Riot notice. Player-facing words follow `GLOSSARY.md`.
- **Type**: Geist for body; Barlow Condensed (`font-display`, bundled from npm, weights 700 and 800 italic imported in `src/index.css`) only for the wordmark, screen titles, team names, champion names in the Draft pick slots, the slot and clock labels, section headings, action buttons and big numbers.
- **Shared styles**: one action button, `<Button size="action">`, with `variant` default (primary), `secondary` or `ghost` (quiet); no one-off button sizes (one exception: the Lock in bar on a champion in the Draft grid is the action button shrunk to the cell). One section heading style, the `section-heading` utility (also table column headings). The Leaderboard and the Result are on them; move other screens over as they are touched.
- **Champion icons**: `<ChampionIcon id name className="size-…" />` (`src/components/ChampionIcon.tsx`) loads `/icons/{championId}.png`, falling back to initials. Files come from `npm run icons` (`packages/pipeline/src/icons.ts`, Data Dragon) into `generated/icons/`; the Vite plugin serves them in dev and copies them into `dist/`. They're Riot artwork: never commit them or move them out of `generated/`. **One deliberate exception:** `assets/draft-vs-logo.png` (the project logo, a banner wall of champion splashes behind the wordmark) is committed by the owner's decision; keep Riot's "isn't endorsed" notice next to it wherever it's shown. Its source page is `generated/logo-collage.html` (option C), exported via `generated/logo-c-export.html` with headless Chrome at 3× (1800×1200).
- **Routes** (react-router 7, `BrowserRouter`): `/` start, `/draft`, `/result`, `/leaderboard`, so browser back/forward works. Draft → result uses `replace` (back from a result goes to start, not into a finished draft), and so does "Play again". Reloading `/draft` or `/result` goes to `/` because game state is in memory. A result is saved to the leaderboard once per seed, even if revisited.

## Commands

```bash
npm install          # uses public npm via the project .npmrc
npm run stats        # build generated/stats.json from ../stl-hackathon-2026-grid-starter (STL_DATA_DIR to override)
npm run stats -- --meta-only   # skip the event-file pass (fast, no bans)
npm run dev          # booth app at http://localhost:5173
npm run build && npm run preview   # production build, what the booth runs
npm test             # Vitest (shared logic)
npm run typecheck
npm run team-logos   # download missing pro team logos from Leaguepedia into team-logos/ (committed)
npm run icons        # download missing champion icons into generated/icons (also runs at the end of `npm run stats`)
npm run check-data   # fails if any data file or .env is tracked or staged
npm run crawl-soloq -- --region na   # Riot API → generated/soloq/{platform}/matches.jsonl (needs RIOT_API_KEY in .env)
npm run stats-soloq -- --region na   # → generated/stats-soloq-{platform}.json
```

### Solo queue crawler (Riot API)

- **Publishing:** `npm run publish-soloq` stages `generated/publish/soloq/` (manifest + versioned stats) and deploys the Firebase Hosting `data` target only. Never put anything else in `generated/publish/` and never weaken `assertOnlySoloq`; GRID data must not reach Firebase. `.firebaserc` comes from `npm run firebase:setup -- <projectId>`; `demo-draft-vs` is the local emulator project (`npm run emulators:data`, port 5050). The app reads it via `VITE_SOLOQ_URL` and falls back to the bundled copy.
- Code: `packages/pipeline/src/riot/` (client, regions, match slimming, crawl, champion mapping), CLIs `crawl-soloq.ts` and `build-soloq-stats.ts`. Counting is shared with GRID in `counts.ts`.
- **Ranked solo (queue 420) and Diamond+ only.** `--min-tier` can narrow to Master/GM/Challenger but never goes below Diamond. Keep it that way unless the user asks.
- `RIOT_API_KEY` lives in `.env` (git-ignored, guarded by `check-data`). Never print it, log it or put it in a URL.
- Crawl output is append-only and resumable; never delete `generated/soloq/` without asking (it can be hours of crawling).
- Champions map to GRID ids by name via Data Dragon; unknown ones get `riot-{key}`.
- Tests use a fake fetch and made-up matches; never call the real API from tests.

### In-app data info and Riot notice

- `apps/booth/src/components/DataInfo.tsx`: the "ⓘ Data" button (every screen) explains the sources in a few lines, and `RiotNotice` is the footer on every screen. **Keep Riot's "isn't endorsed by Riot Games" notice visible**; it's required by Riot's policies.
- The panel has four parts: the two sources side by side (Pro draft: GRID games, the pro team's own records, the minimap; Solo queue: Riot API games, no teams), then what we take from the games and where it shows in the app, and the draft score's five parts. Keep it in step with what the app actually uses and shows (e.g. when a score part changes), short and in League terms, not stats jargon; it fits 1920×1080 without scrolling.

Node: 20.19+ works (zstd via the `fzstd` fallback). Node 22.15+/24 decompresses with built-in `zlib` and is faster; `.nvmrc` says 24.

## Data facts (verified 2026-11-19 against the data repo)

- 1,737 finished LoL games, 745 series, LCK / LEC / LTA / LCS, 2025–2026. 156 champions.
- **Lanes are NOT in the data reliably.** `meta/rosters.csv` row order is lane order (Top, Jungle, Mid, Bot, Support) only in early-2025 events; from mid-2025 on, 45–100% of teams per event use another order. The pipeline infers lanes (`packages/pipeline/src/lanes.ts`): seed from slot order, then iterate choosing the best of 120 lane permutations per team using P(lane | champion) × P(lane | player). It converges in ~5 passes and gives clean roles (e.g. Nami/Alistar support only, Lucian/Ashe bot). Never trust raw slot order. 17 team-games don't have exactly 5 rows; skip them.
- **Sample sizes are small.** Median ~57 games per champion; 58 champions have < 20. 29 patches with ~20–130 games each. So: smooth win rates toward 50% (`(wins + 0.5k) / (games + k)`, k ≈ 20) and use a weighted window of recent patches, never a single patch.
- Blue side wins 52.8% (917 / 1,737).
- Only count games listed in `meta/games.csv` with `finished == True` and a patch. That drops rolled-back/restarted games (`series-!started-game`) automatically.
- Join on IDs (`character_id`, `team_id`, `game_id`), all strings; names can change. IDs are unique per `title` (`lol`/`val`).
- Bans and pick order exist only in the event files: the last `seriesState.games[].draftActions` (`type` ban/pick, `drafter.id` team, `draftable.id/name` champion). Pro order: bans B R B R B R, picks B R R B B R, bans R B R B, picks R B B R.
- Event files stream as zstd JSON Lines; each event's `seriesState` is a full snapshot (large). Never load a whole file into memory; never print whole envelopes.
- Per-event gold (`netWorth`) and objectives are available for champion power curves (planned for the sim).

## Game rules

Full rules for humans: [docs/game-rules.md](docs/game-rules.md). Keep it in sync with the code.

- **No lanes during the draft.** `TeamDraft.order` is the pick order; `TeamDraft.picks` (lane → champion) is a hidden best-fit assignment (`autoLanes` in `shared/lanes.ts`) used for scoring and the AI. Apply picks with `pickChampion`, not `applyAction`, so lanes are re-fitted.
- **Solo queue is switched off for now** (owner's call, 2026-12-14; it will come back): `SOLOQ_ENABLED = false` in `lib/stats.ts` skips loading the Solo queue stats, so every game is `"pro"`, and the Start data-source choice, the Leaderboard source tabs and the Data panel's Solo queue text are hidden. Keep all Solo queue code working behind that flag; don't delete it.
- **Data source per game**: `Session.source` is `"pro"` (GRID `stats.json`) or `"soloq"` (`stats-soloq-{platform}.json`, served as `/stats-soloq.json`, optional). `loadStats()` returns both; build each `StatsIndex` from the session's source. Leaderboard rows store `source` and each source has its own board (rows without it are pro). Side choice: `StartChoice.side` (`"random"` by default).
- **Pro teams**: Pro draft plays as a GRID team (Cloud9 Kia by default, `defaultTeam` in App) vs a random team with ≥30 games (vs Friend: `StartChoice.team2` if Player 2 picked one; `TeamSelect` in `Start.tsx` greys out the other player's team; `App.begin` still rolls the random team first so the seed sequence doesn't change). `DraftState.teamIds` holds them; `scoreTeam(..., team)` uses `teamWinRate` for champion strength, adds `teamHistory` (record vs the enemy's picks) and takes Side advantage from the team's own record on its side (`sideEdge`: side win rate minus overall, smoothed toward the general blue-side edge; `TeamInfo.sides`, counted in `buildTeamStats`; rows without it use the general edge). Always score through `scoreDraft` / `scoreSide` so teams are included. Team data is `stats.json` `teams` + `teamChamps` (GRID only).
- **Hover then lock in**: clicking a champion in the grid sets `hovered` (previewed in the pick or ban slot being filled); the Lock in pick / Lock in ban button on the hovered card (a sibling of the card button) or at the end of the hover line, or Enter, locks in (no double-click lock in, and the button ignores the second click of a double-click, so a fast double-click on a cell never locks in). Timeout locks the hovered champion, else `aiMove(..., "easy")`. On the AI's turn the grid and filters stay usable: a click is a peek (`peek` in `Draft.tsx`) that the hover line shows from the player's side; there's no Lock in and the AI's slot preview is unchanged. vs the AI the hover line never shows the AI's own hovers (only its slot does). The AI's ban or pick keeps the player's peek (unless taken), filters and grid scroll (`act`: `byAi`; the scroll is restored in a layout effect with snapping briefly off, since Chrome otherwise re-snaps to the card it followed, which may have moved to the end as taken); a human's own lock-in clears them and scrolls to the top. The grid scrolls with the `scroll-slim` scrollbar and a "More champions ↓" cue while cards are below.
- **Turn clock per mode**: `Assist.turnSeconds` (Easy `null` = untimed: no tick, no low-time warnings, no auto lock-in; Normal 45; Hard and Friend 30). Read it through `clock`/`timed` in `Draft.tsx`, never a constant. Untimed games pace the AI against `REAL_TURN_SECONDS`. Trading stays 60 s everywhere.
- **AI pacing** (`shared/pacing.ts`): `planAiTurn` plays each AI turn at human speed: `aiThinkMs` picks 4 s up to 1 s before the clock (`AI_MIN_TURN_MS`, `AI_LOCK_MARGIN_MS`), skewed by difficulty (`SKEW`: Easy leans long, Hard short), plus 0–2 decoy hovers (`aiMove(..., "easy")`) before the real choice. `Draft.tsx` keeps it in `aiPlan` (per-turn RNG from seed + step, so StrictMode and replays plan the same turn) and shows the AI's hover via `aiHover`; the turn clock ticks on AI turns too (except untimed Easy).
- **Role-aware bans**: AI bans, `recommendBans` and comfort picks weight champions by `openRoleShare` (share of their pro games in the enemy's still-open roles). Keep any new ban logic going through it.
- **Ban turns**: same layout as a pick turn. The team pool filter keeps the opposing team's champions (`viewTeam` = enemy when a human bans). `recommendBans` (`shared/recommend.ts`) ranks bans by how much each would raise the enemy's score lead; the Best bans panel shows it.
- **Minimap paths**: `rolePosition` only uses `tracks` with a real sample at least every `MAX_PATH_GAP` (2) minutes up to the simulated game's end (`covers`, `until` = the last event's minute; else ones covering the current minute). Tracks are -1 after their game ended and, in a few games, for 10–20 minutes mid-game; holding the last point over those froze champions on the map, often in base.
- **Minimap sim** (Pro draft result): `generated/positions.json` from `positions.ts` (full `npm run stats`), loaded lazily (`lib/positions.ts`), drawn by `Minimap.tsx` using `minimapFrame` (`shared/minimap.ts`). Sim events carry `kind`/`killer`/`victim`/`structures` for it. GRID-derived: may be committed and served by the hosted app (see Data license rules).
- **Simulated game** (`shared/sim.ts`, tested in `sim.test.ts`): the winner is drawn first with exactly `blueWinChance` (calibrated: don't go back to deciding it from the gold lead, which overshot), then exchanges lean its way (`lean`). Fights come from `StatsFile.tempo` (`GameTempo`: games running and fights starting per minute, fight results `a`–`b`; built by `buildTempo` in `pipeline/src/positions.ts` from kill times in the per-series caches, written into `stats.json` after the positions pass; `FALLBACK_TEMPO` when missing). Game length is drawn from `tempo.gamesAt`. Objectives and towers come from `tempo.objectives` (per kind and occurrence: games and a minute histogram, `buildObjectives` in `positions.ts`; drawn in `OBJECTIVE_ORDER` with `RESPAWN_MIN`), else the old fixed script. The per-series caches hold `kills`, `ends` and `plays2`; caches without them are resampled (a full pass over the event files). A fight is one `kill` event with `kills` per side; the minimap's kill score sums them. All plays are scheduled, then run in minute order.
- **MVP and ACE**: the sim credits every kill (killer weighted by role, `KILL_SHARE`, an approximation), death, 1–3 assists, objective and tower to a champion (`SimResult.players`); `performance` = kills×3 + assists×1.5 − deaths + objectives. `mvp` is the best on the winning team, `ace` the best on the losing team. The Result header shows K/D/A under each champion once the game ends, the MVP framed gold (`mvp`) and the ACE purple (`ace`), each with a label. Leaderboard rows store the player's own one (`LeaderboardEntry.award`: index into `champions`, MVP if they won, ACE if they lost; missing on older rows) and the Leaderboard frames that champion the same way.
- **No Atakhan** (owner's call, 2026-12-14): the sim, minimap, pipeline and data leave it out; the Herald holds the pit until Baron at 25:00. Don't add it back.
- **Objectives on the minimap**: `liveObjectives` (`shared/minimap.ts`, tested in `minimap.test.ts`) says which are up at the frame's minute from the game's timers (`SPAWN`: Drakes 5:00 then 5 min after a take until a team's fourth (Soul), Elder 6 min after the Soul and after each Elder, Grubs 6:00 until their last take or 15:00, Herald 15:00 until taken or 25:00, Baron 25:00 then 6 min after a take) and the shown takes; the sim enforces the same Soul/Elder rule (`drake`/`elder` in `sim.ts`). `Minimap.tsx` draws Riot's minimap icons, the same CommunityDragon `ux/minimap/icons` fogline uses, downloaded by `npm run icons` as `generated/icons/objective-*.png` (hyphens: the Vite plugin serves `[A-Za-z0-9-]` names only). The map only updates at sim events, so a spawn shows from the next play.
- **Result scrubbing**: `view` (events shown on the map) is separate from `shown` (events played); the slider and clicking a play-by-play event set it, "Back to live" clears it. The play-by-play sticks to the bottom unless the reader scrolled up (instant scroll; smooth scrolling broke the stick detection).
- **Start screen** (`Start.tsx`): two columns (`lg`+). Left: "DRAFT/VS" text wordmark over `SplashWall` (the most-played pro champions' splashes in colour, dimmed, in two columns drifting in opposite directions at different speeds: `animate-wall-up` / `animate-wall-down`, still with reduced motion; the band grows into the column's free height on `lg`), pitch line, name field (two in Friend), four tiles as one choice (shown Normal, Hard, Pro, Friend; ids `easy`/`normal`/`hard`/`local`; default `easy`, i.e. Normal; white when selected), the draft helpers switch (Friend only), PLAY, a line naming the team you draft as, and one compact "team · side · data source" row that expands in place (room for a team picker per player). Right: today's top 5 for the data source with "Beat N to take the top spot" (or "Set the score to beat"), and a Full leaderboard link. Below `lg` it stacks and PLAY is pinned to the bottom. No other decorative animation.
- **Tooltips** wait 700 ms (`TooltipProvider` in `main.tsx`), so scanning the champion grid doesn't flash them. The Result's score explainers (`ClickTip` in `Result.tsx`) wait 1 s on hover but open at once on a click.
- **Help level names**: players see the levels as **Normal, Hard, Pro** (`HELP_LEVEL_LABEL` in `lib/leaderboard.ts`, used by the Start tiles, the AI nickname and the leaderboard). The stored ids stay `easy` / `normal` / `hard` (leaderboard rows keep them), and this file and code comments name levels by id: "Easy" here means the id `easy`, shown as Normal. Player docs (game-rules, README, GLOSSARY) use the shown names.
- **Difficulty = help, not AI strength**: the in-game AI always uses `aiMove(..., "hard")` / `aiTrade(..., "hard")`. `ASSIST` in `Draft.tsx` maps mode → `scoutingPeriod`, `suggestions`, `liveScore`, `scoutPanels`, `counters`, `turnSeconds` (Easy all, untimed; Normal no suggestions, 45 s; Hard only the pre-draft scouting report, no counters, scores "?" until the result, 30 s; Friend all but the scouting period, 30 s). The stat panels read this table through `statPanels`.
- **Matchup intro**: `MatchupIntro.tsx`, Pro vs AI only (`intro` state in `Draft.tsx`; `paused = intro || scouting` gates the clock, AI and hovering). The opponent is chosen in `App.begin` before the intro; the roulette reel just ends on it. Reveal has a timer fallback in case the CSS transition's end event never fires.
- **Scouting period**: every AI level + Pro only (`scouting` state in `Draft.tsx`, `ScoutingReport`). While it's on: no turn timer, no AI moves, no hovering, no pulsing slots; START DRAFT / Enter ends it.
- **Draft layout (the original layout, modernised)**: `Draft.tsx` fills the window inside the app's centred 1400 px frame (`App.tsx`; don't widen it, the owner wants it centred). Top: `TeamPlate` · phase, source/patch, Quit (two clicks) and `Clock` · `TeamPlate`. Middle: `ScoutRail` (your suggestions + `ScoreBars`, 280 px) · champions · `OpponentRail` (the other team's panels + "Answers to their picks", 280 px); a rail is left out when it has no panels (Hard has neither, so the cards take the full width). The champions column: search, team pool, position filter, `HoverLine`, then cards (`CARD_H` 136 px minimum, `minmax(140px,1fr)` columns: icon, name, "Win x% · Pick y%", one hint from `hints`: best ban, "↑ x% vs [enemy]" from `answersTo`, or the Good picks reason; no team record star, that's in the hover line). The grid's height is measured (`gridBox` ResizeObserver): it fits as many rows of at least `CARD_H` as it can, then stretches them (`gridRows.rowH`) so the grid ends level with the rails; with row snapping, half a card never shows. Taken champions are listed last. Bottom: `TeamBoard` per side (bans row + five pick slots) and the draft scores between (one line, never wrapping). `ScoutingReport` or `TradingCard` take the middle before and after the turns; during the scouting report the plates and the bottom strip are hidden so the report fits without scrolling (as it did in the old layout). What the grid lists comes from `filterPool` (`shared/recommend.ts`, tested in `pool.test.ts`); filters reset in `act`. Scouting data: `comfortPicks`, `strugglesAgainst`, `bestPartners`, `answersTo`, `mostBanned`, `strongestNow` in `shared/recommend.ts`.
- **Stat panels**: `statPanels` (`shared/panels.ts`, tested in `panels.test.ts`) decides which panels a help level shows on a pick or ban turn, and whether pro teams are in play (else the Solo queue versions); with `fixed` (every game vs the AI) the other team's panels are both shown all draft instead of following the turn, so single player info never flips. `panelEntries` fills each (`goodPicks`: `strongestPicks`, `answersTo`, `bestPartners`, `comfortPicks`, capped at `PANEL_CAP`, no taken or repeated champions; `bestBans`; the enemy's `strugglesAgainst` / `comfortPicks` minus filled roles; `strongestNow` / `mostBanned`). `scoreParts` lists the score parts (Team history only with teams). `ScoutRail` / `OpponentRail` in `Draft.tsx` lay them out for `actingSide`; the other team's rail is headed by its logo and "Their scouting" (full name on hover), never the team name, which truncates; a click calls `hoverFromPanel`. Lists drop whole entries via a hidden wrap column (`EntryList`), never part of one. Reasons must fit one line in the 280 px rail (checked by the screenshot script).
- **Whose turn**: `TeamPlate` and `TeamBoard` get `turn` (`you` / `ai` / `idle`, from `turnOf` in `Draft.tsx`; unset before the draft, in the scouting report and in trading). The drafting plate's top bar thickens and breathes (`animate-turn-breathe`) in `--turn`: white on a human's turn, the side colour on the AI's. A chip after "Blue side · picks first" says "Your turn", "AI's turn", or "Dana's turn" vs Friend, and the other plate (logo, name, side line; never its badge) and board are dimmed.
- **Which team is yours** (beginner friendly): each `TeamPlate` has a badge from `badgeOf` beside the name: "You" filled in the side colour and "AI" outlined vs the AI, each player's name filled vs Friend. It is never dimmed. `ScoutingReport` heads each team the same way (YOU / AI badge, "Blue side · picks first"). The side line always says the side and pick order, and `TeamBoard`'s bans row is labelled by `ownerOf` ("Your bans", "AI bans", "Dana's bans").
- **Hover line**: `championBanner` (`shared/banner.ts`, tested in `banner.test.ts`) decides what is said about the hovered champion (yours, or the AI's on its turn); `HoverLine` in `Draft.tsx` lays it out in one 72 px line (icon, name, usual lane, pick/ban rates, the tiles as "value label" pairs that drop whole when they don't fit, Lock in). Point of view (`bannerView`): vs the AI always the player's side, with `enemyTeam` set so the team tile is the other team's record against the champion (`enemyTeamTile`, good when they mostly lost); vs Friend the drafting side on a pick and the other side on a ban, with the team's own record (`teamTile`). Tiles: win rate; the team tile (Pro draft with teams only); win rate with the side's pick it has the most games alongside; win rate into the enemy's champion in the lane it would take (`bannerLane`: `autoLanes` over the side's picks plus it, only when `Assist.counters`). A tile with no games has no `value` (the UI shows a dash). Under `LOW_DATA_GAMES` all-patch games it says the numbers are rough. Tones come from `toneOf` (±`TONE_MARGIN` around 50%) and show as an arrow as well as a colour.
- **Team plates and boards**: `TeamPlate` (header) shows the side accent, logo, team name, side and who drafts. `TeamBoard` (bottom) shows five ban slots and five pick slots with splash art (`ChampionSplash`, `/icons/splash/{id}.jpg`, falls back to the square icon) and the champion name. Pick order during the draft (the slot being filled has a white frame and previews the human's or the AI's hover; a pick slot says "Picking" (in the last 5 s of a human's turn instead a big red countdown number, keyed so `animate-countdown-pop` beats each second, over a dark label: "Auto-locks X in N", or just "Auto-lock" when the slot is under 120 px tall, via a size container query), a ban slot has no label (it would cover the champion) and its frame blinks, `animate-slot-blink`; locked bans are greyed and crossed out with a red line); lanes with lane badges in trading, where a human's picks are buttons.
- **Team logos**: `TeamLogo` loads `/team-logos/{team_id}.png` from `team-logos/` (committed images; `npm run team-logos` adds missing ones from Leaguepedia and never overwrites), falling back to a monogram. `team-logos/SOURCES.tsv` lists GRID team names, so it stays git-ignored. Don't use the lolesports.com website's API key; it isn't ours.
- **Trading phase** (`shared/trading.ts`): 60 s after the last pick, trades (swaps within one team) allowed until 20 s remain (`TRADE_PHASE_SECONDS`, `TRADE_LOCK_SECONDS`). AI trades with `aiTrade`. In vs Friend both panels are live, each with its own Lock in.
- Lane icons are Riot's position icons, downloaded by `npm run icons` to `generated/icons/lane-*.png` (`LaneIcon` component, shown white).

## Scoring and tuning

Full explanation for humans: [docs/data.md](docs/data.md). Keep it in sync when you change the pipeline, `StatsIndex` options or scoring weights.

- Knobs live in `DEFAULT_STATS_OPTIONS` (`shared/stats.ts`) and `DEFAULT_WEIGHTS` (`shared/scoring.ts`).
- Champion win rate = two-level shrinkage: patch window → that champion's all-patch rate in the lane (k=40) → 50% (k=100). Without this, greedy AIs pick 5–7-game flukes.
- Matchups and synergy are sparse, so they also use patches before the window at weight 0.3.
- Calibration so far is AI-vs-AI only (hard vs normal ≈ 65%, normal vs easy ≈ 91%). **Not yet done:** fit `winChanceScale` by scoring real pro drafts against their actual results. Until then, win percentages are illustrative.
- Quick calibration: write a throwaway script in `packages/pipeline/src/` that plays AI-vs-AI drafts with `aiMove` and averages `scoreDraft`; run it with `npx tsx`, then delete it.

## Conventions

- **Stats file stores counts (`games`, `wins`), not percentages.** Smoothing, patch windows and weights are applied at runtime in `StatsIndex`, so tuning never needs a pipeline rerun.
- Key champions by GRID `character_id`; names/tags live in a lookup.
- All randomness goes through the seeded RNG in `shared/rng.ts` so any game can be replayed from its seed.
- Leaderboard writes are wrapped in try/catch; the game must still work if IndexedDB is unavailable.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `daniel112/c9-hackathon-draft-vs` (use the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root (created lazily). See `docs/agents/domain.md`.
