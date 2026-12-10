# Game rules

How a Draft VS game runs, and how it follows the pro (tournament) draft.

## 0. Start screen

Two columns. The left one has the **DRAFT/VS** wordmark, the name field, four tiles and a big **PLAY** button; the right one shows **today's top 5** for the selected data source in large type, with "Beat N to take the top spot" (or, on an empty board, an invitation to set the score to beat) and a link to the full leaderboard. On small screens the columns stack and PLAY is pinned to the bottom. Press Enter anywhere to play; with a name missing, the field asks for one and the game doesn't start. Your last choices are kept for Play again and when you come back to Start.

Team, side and data source keep their defaults and sit in one compact row under PLAY ("Cloud9 Kia · Random side · Pro draft"); **Change** opens it in place.

1. **Name** (two names in vs Friend).
2. **Opponent (four tiles, one choice):** AI Easy ("Full help · No clock"), Normal ("Some help · 45 s turns", the default) or Hard ("No help · 30 s turns"), or Friend ("Two players · 30 s turns") on the same screen. Friend adds a second name field beside the first. **The AI always drafts at full strength** (it counters you, bans your best options and makes its best lane trades); difficulty only sets your clock and how much help you get:

   | | Pick/ban clock | Scouting report before the draft (Pro) | Scouting panels (synergy, counters) | Counter-pick hints on cards | Suggested bans | Live draft score |
   |---|---|---|---|---|---|---|
   | **Easy** ("Full help") | none: take as long as you like | yes | yes | yes | yes | yes |
   | **Normal** ("Some help") | 45 s | yes | yes | yes | no | yes |
   | **Hard** ("No help") | 30 s (real draft time) | yes | no | no | no | no: shown as "? vs ?", revealed on the result screen |
   | **Friend**, helpers on (default) | 30 s | no | yes | yes | yes | yes |
   | **Friend**, helpers off | 30 s | no | partners only | no | no | yes |

   Champion cards otherwise (win rate, pick rate, team records) look the same on every level. The trading phase is 60 seconds on every level.

   **Draft helpers (vs Friend only).** An on/off switch under the tiles, on by default and remembered for the next game. Off hides the ban suggestions (Suggested bans, "Their comfort picks · ban these", Most banned) and the counter-pick info (▲/▼ matchup hints on cards, Answers to their picks, Struggles against, Strongest now). Best partners (synergy with your picks), "Your comfort picks · protect" and the live score stay.
3. **Data source** (in the compact row):
   - **Pro** uses pro matches from LCK, LEC, LTA and LCS (GRID data): the pro meta, comfort and flex picks.
   - **Solo queue** uses Ranked Solo/Duo games played by Diamond+ players (Riot API): what wins in high-elo ranked. It's only selectable when solo queue stats have been built on the machine (`npm run crawl-soloq`, then `npm run stats-soloq`).
   - Win rates, matchups, the role filter and the AI all use the chosen data. Each has its own leaderboard, because the scores come from different games.
4. **Team and side** (in the compact row):
   - **Team (Pro only):** you play as a pro team, **Cloud9 by default** (any team with at least 30 games can be chosen), against a **random pro team** picked each game (shown as "?" until you press PLAY). In vs AI, the AI is that team.
     - **vs Friend:** each player has a team picker. Player 2 can pick any team (same list) or leave it on **Random team**, the default. The two players can't pick the same team: the other player's team is greyed out, and if Player 1 takes Player 2's team, Player 2 goes back to random. Both choices are kept for the next game. The side choice is still Player 1's; Player 2 plays the other side.
     - Scores use each team's own record (all patches). A champion your team wins with scores higher than its general win rate (pulled toward the general rate, so 2–0 counts less than 18–6).
     - **Team history** is a score line: how your team has done against the champions the other team picked.
     - Champion cards show ★ and your team's record with that champion; the tooltip adds its record against it. **Team pool** filters the list to champions your team has played.
     - The AI plays its team's comfort picks and bans yours.
   - **Side:** ? (random, default), Blue (first pick) or Red (last pick, counter-pick). In vs Friend it's Player 1's side.

The patch is picked at random from patches with at least 30 games in the chosen data.

## 1. Draft (bans and picks)

**Matchup intro (Pro draft vs AI: Easy, Normal, Hard).** After PLAY, a full-screen cinematic: your team on one side (logo, name, side, record in the data, your name), a big VS, and a roulette of pro teams on the other side that spins, slows down and lands on your random opponent, then shows its side and record. It continues to the draft by itself about two seconds after the reveal (about 6 seconds in all); click, Enter, Space or Skip to go straight on. The draft clock and the AI wait until it's over. vs Friend and solo queue drafts skip it.

**Scouting period (every AI level, Pro draft only).** Before the first ban, the middle of the screen shows a scouting report with no clock: each team's comfort picks (yours "you're best with these", theirs "ban these") and the champions each team struggles against (yours "watch out for these", theirs "pick these"), plus three tips. Nothing happens until you press **START DRAFT** (or Enter); then the first turn's clock starts (Easy has no clock, and the report says so). vs Friend and solo queue drafts start straight away.

Pro draft order, 20 steps. Each human turn has **45 seconds on Normal** and **30 seconds on Hard and vs Friend** (real draft time). **Easy has no clock**: no timer bar draining, no countdown or red warnings, and nothing is ever locked in for you; confirm with the button, Enter or a double-click when you're ready.

**The AI drafts at human speed.** Each AI ban or pick takes between **4 seconds** and **1 second before its clock runs out**, like a real drafter, and its clock drains the same way yours does (on Easy there's no clock; the AI still takes its time as if on a 30-second one). Difficulty sets the pace: on **Easy** most AI turns take the longer side (around 20+ seconds, time to watch and think), on **Normal** around 15–20 seconds (of its 45), and on **Hard** it's mostly quick (often under 10 seconds). It hovers a champion first (shown in its ban slot or pick banner, like your hovers), sometimes switches to one or two other likely champions, and then locks in. The champion it locks in doesn't depend on the pace: it always drafts at full strength. Timings come from the game's seed, so a replay plays out the same.

**Layout (broadcast style).** Team bars across the top (logo and name; blue left, red right). The champion pool is in the middle, with a scouting panel on each side. Bans sit in a row above the pick strip, split **3 · 2** per team (ban phase 1 and ban phase 2; red mirrored). The bottom strip holds five portrait pick cards per team around a centre block with the phase, both draft scores and the countdown (an arrow points at the team on the clock). A timer bar along the top of the strip drains toward the centre on the acting team's half.

**Low time.** At **10 seconds** left the timer bar turns red, thickens and beats once a second (on any timer, including the trading phase). On a human's turn a large countdown also pops up over the slot being picked or banned. At **5 seconds** the screen edges glow red, getting stronger each second, and the slot and centre panel say what happens at 0: "Auto-locks [champion] in N" or "Random pick in N". The AI's turns only get the red bar. None of this happens on Easy, which has no clock. With reduced motion turned on, the colours stay and the animation stops.

**Scouting panels** are read from the point of view of whoever is drafting:

| Phase | Your panel | Opponent's panel |
|---|---|---|
| Bans | Your comfort picks (to protect), live score | Their comfort picks (to ban) |
| Picks | Best partners for your picks, live score | Struggles against, answers to their picks |
| Trading | Live score | Live score |

Hover the live score or any of its rows for about a second to see what that part means, how it's calculated, and which picks produce the current number (for example each duo's win rate under Synergy). The result screen's Draft scores table works the same way: point at a row name for what it means, a team's number for that team's picks, and "Win chance" for how the scores turn into a percentage.

Comfort picks are the team's most-played champions with its record; "struggles against" are champions the team has a losing record against (3+ games); best partners use duo win rates with your picks; answers use lane matchups against each enemy pick in its usual role. In solo queue (no teams), comfort picks become "Most banned" and struggles become "Strongest now". Click any row to hover that champion. Panels show on wide screens (1280 px and up).

**Hover, then lock in.** Clicking a champion only hovers it: it previews, pulsing, in your current pick banner or ban slot. A **Confirm pick** (or red **Confirm ban**) button appears on the hovered champion's card; press it, press Enter, or double-click the card to confirm. Clicking a suggested ban hovers it and scrolls its card into view. You can hover something else until you lock in. If the timer runs out, the hovered champion is locked in; if nothing is hovered, a sensible random champion is chosen.

| Phase | Order |
|---|---|
| Ban phase 1 | Blue, Red, Blue, Red, Blue, Red |
| Pick phase 1 | Blue, Red, Red, Blue, Blue, Red |
| Ban phase 2 | Red, Blue, Red, Blue |
| Pick phase 2 | Red, Blue, Blue, Red |

**Picks have no lane.** As in pro play, a team picks champions in its fixed order, not by role. Your first pick isn't "top"; it's just your first champion. During the draft, each team panel shows picks in order, and the row being picked right now pulses.

**Ban turns.** When it's your ban:
- In Pro draft the champion cards switch to the **opposing team's** record (★ in their side colour, "Their pool" filter), so you can see what they're good at. On your picks they switch back to your own team.
- Bans only target roles the other team still has to fill: once they've picked a bot laner, bot-only champions drop out of the AI's bans and the suggestions (flex champions count by how often they play an open role), and their comfort list marks them "role filled".
- **Suggested bans** (up to three, also tagged "Best ban" on their cards): the champions that would raise the enemy's score lead the most if they picked one next, given everything picked and banned so far. In Pro draft that includes the enemy team's comfort picks and record. Click a suggestion to ban it. Hover for the estimated swing in points.

**Role filter.** Above the champion list, filter by lane (All, Top, Jungle, Mid, Bot, Support). It groups champions by their **usual role**: the lane they're most played in across all pro games in the data. It's only a browsing aid; it doesn't decide where a champion ends up. Hover a champion to see its usual role and how often it's played there (for example "Usually support (100% of its pro games)"). Pro play has some surprises, like Shen mostly played support and Malphite mostly jungle.

Behind the scenes, the game fits each team's champions to the lanes pros play them in most, so the live draft score and the AI have something to work with. Players don't see these lanes until the trading phase.

## 2. Trading phase (flex swaps)

How flex swaps work in pro draft:

- **Pick order stays fixed.** Unlike solo queue, where teammates swap draft positions, pro teams pick champions in their assigned order and trade champions afterwards.
- **Trading phase deadline.** Champion swaps happen once all ten champions are locked in, and trades must finish before 20 seconds remain on the timer, so players have time to set runes and Summoner Spells.

In Draft VS:

- The trading phase starts as soon as the last champion is picked and **lasts 60 seconds**.
- Lanes are revealed, shown with lane icons. Each champion starts in its usual role.
- **Trades are open for the first 40 seconds** (until 20 seconds remain). Click one of your champions, then another, to swap their lanes. You can only trade within your own team.
- Your draft score updates live, and the panel shows the change since trading began. Champions in a lane they've played fewer than 10 pro games in are tagged **off-role** (−4 points).
- **Lock in** when you're happy. When every human player has locked in, the game starts.
- At **20 seconds left** trades close ("runes & spells"). The game starts at 0, or straight away with **Start the game**.
- A notice appears in the header bar (where the turn timer was) and in the centre panel; there are no pop-ups.

**vs AI:** the AI makes its trades about a second into the phase and says what it changed. On every difficulty it picks the lane arrangement that maximises the gap between the two scores, so it also plays the lane matchups. It only trades for a gain of more than half a point.

**vs Friend (one screen, one mouse):** both team panels are live at the same time. Each player can only swap their own team, so there's never a conflict, and each has their own **Lock in** button. Players take turns with the mouse inside the 40-second window; the game starts as soon as both have locked in.

## 3. Result

The final lanes are scored ([how scoring works](data.md#draft-score-and-win-chance)), a short game is simulated, and human players' scores go on the leaderboard.

In a **Pro draft**, the simulated game plays on a Summoner's Rift minimap: champions move like real pro players in their role did at that minute, gather for each fight or objective, and towers grey out as they fall. A clock and kill score sit in the corners, and the play-by-play runs alongside and follows the newest event (scroll up to read back; it stops following until you scroll back down).

**Scrub the timeline.** Drag the slider under the map (or use the arrow keys, Home/End) to go back to any earlier play and see where everyone was; clicking an event in the play-by-play jumps there too and highlights it. "Back to live" (or "Jump to end" once the game is over) returns to the latest play. See [Minimap simulation](data.md#minimap-simulation-positionsjson).

Code: draft order in [`draft.ts`](../packages/shared/src/draft.ts), provisional lanes in [`lanes.ts`](../packages/shared/src/lanes.ts), trading rules and AI trades in [`trading.ts`](../packages/shared/src/trading.ts), UI in [`Draft.tsx`](../apps/booth/src/screens/Draft.tsx).
