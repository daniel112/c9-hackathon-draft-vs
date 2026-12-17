# Game rules

How a Draft VS game runs, and how it follows the pro (tournament) draft.

## 0. Start screen

Two columns. The left one has the **DRAFT/VS** wordmark, the name field, four tiles and a big **PLAY** button; the right one shows **today's top 5** for the selected data source in large type, with "Beat N to take the top spot" (or, on an empty board, an invitation to set the score to beat) and a link to the full leaderboard. On small screens the columns stack and PLAY is pinned to the bottom. Press Enter anywhere to play; with a name missing, the field asks for one and the game doesn't start. Your last choices are kept for Play again and when you come back to Start.

Team, side and data source keep their defaults and sit in one compact row under PLAY ("Cloud9 Kia · Random side · Pro draft"); **Change** opens it in place.

1. **Name** (two names in vs Friend).
2. **Opponent (four tiles, one choice):** AI Normal ("Full help · No clock", the default), Hard ("Some help · 45 s turns") or Pro ("No help · 30 s turns"), or Friend ("Two players · 30 s turns") on the same screen. Friend adds a second name field beside the first. **The AI always drafts at full strength** (it counters you, bans your best options and makes its best lane trades); difficulty only sets your clock and how much help you get:

   | | Pick/ban clock | Scouting report before the draft (Pro) | Good picks right now / Best bans | Their weak spots / comfort picks (Solo queue: strongest / most banned) | Draft score panel | "Into" tile on the hover line |
   |---|---|---|---|---|---|---|
   | **Normal** ("Full help") | none: take as long as you like | yes | yes | yes | yes | yes |
   | **Hard** ("Some help") | 45 s | yes | no | yes | yes | yes |
   | **Pro** ("No help") | 30 s (real draft time) | yes | no | no | no: hidden until the result screen | no |
   | **Friend**, helpers on (default) | 30 s | no | yes | yes | yes | yes |
   | **Friend**, helpers off | 30 s | no | no | no | yes | no |

   The hover line (win rate, team record, partner) looks the same on every level. The trading phase is 60 seconds on every level.

   **Draft helpers (vs Friend only).** An on/off switch under the tiles, on by default and remembered for the next game. Off hides the suggestions (Good picks right now, Best bans) and the counter-pick info (the other team's weak spots and comfort picks, or Strongest right now and Most banned in Solo queue, and the hover line's "Into" tile). The draft score panel stays.
3. **Data source** (in the compact row). **Solo queue drafting is switched off for now** (`SOLOQ_ENABLED` in `apps/booth/src/lib/stats.ts`): every game is Pro draft and the choice below is hidden. When it's back:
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

Every draft is scored on the **latest season** in the chosen data (the 2026 season: all 16.x patches together, 450 pro games). There is no random patch, so everyone on the leaderboard is scored on the same numbers. The draft header and the leaderboard say "2026 season"; leaderboard rows from before this change show the single patch they were scored on ("Patch 15.8") and ran about 9 points lower.

## 1. Draft (bans and picks)

**Matchup intro (Pro draft vs AI: Normal, Hard, Pro).** After PLAY, a full-screen cinematic: your team on one side (logo, name, side, record in the data, your name), a big VS, and a roulette of pro teams on the other side that spins, slows down and lands on your random opponent, then shows its side and record. It continues to the draft by itself about two seconds after the reveal (about 6 seconds in all); click, Enter, Space or Skip to go straight on. The draft clock and the AI wait until it's over. vs Friend and solo queue drafts skip it.

**Scouting period (every AI level, Pro draft only).** Before the first ban, the middle of the screen shows a scouting report with no clock. Each team is headed by its logo, name, the same **YOU** / **AI** badge as in the draft and its side ("Blue side · picks first"), then each team's comfort picks (yours "you're best with these", theirs "ban these") and the champions each team struggles against (yours "watch out for these", theirs "pick these"), plus three tips. Nothing happens until you press **START DRAFT** (or Enter); then the first turn's clock starts (Normal has no clock, and the report says so). vs Friend and solo queue drafts start straight away.

Pro draft order, 20 steps. Each human turn has **45 seconds on Hard** and **30 seconds on Pro and vs Friend** (real draft time). **Normal has no clock**: no timer bar draining, no countdown or red warnings, and nothing is ever locked in for you; lock in with the button or Enter when you're ready.

**The AI drafts at human speed.** Each AI ban or pick takes between **4 seconds** and **1 second before its clock runs out**, like a real drafter, and its clock drains the same way yours does (on Normal there's no clock; the AI still takes its time as if on a 30-second one). Difficulty sets the pace: on **Normal** most AI turns take the longer side (around 20+ seconds, time to watch and think), on **Hard** around 15–20 seconds (of its 45), and on **Pro** it's mostly quick (often under 10 seconds). It hovers a champion first (shown in its ban slot or pick banner, like your hovers), sometimes switches to one or two other likely champions, and then locks in. The champion it locks in doesn't depend on the pace: it always drafts at full strength. Timings come from the game's seed, so a replay plays out the same.

**Layout.** Like the original draft screen, in a 1400-pixel frame centred on the screen. Along the top, a name plate per team (blue on the left, red on the right): a bar in the side colour, the team's logo and name, a big badge saying who drafts it (**YOU** filled in your team's colour, **AI** outlined, or each player's name vs Friend), and the side in words with its pick order ("Blue side · picks first", "Red side · picks last"). The badge never dims, so you can always find your team and colour at a glance. Each bans row is labelled with whose bans they are ("Your bans", "AI bans"). Between the plates: the phase, the data source and patch, a Quit button (it asks for a second click), and the clock (during the scouting report only the phase and Quit, so the report fits). Under them, three columns: **your scouting** on the left (suggestions and the draft score), the **champions** in the middle, and **their scouting** on the right (the other team's weak spots and comfort picks, and answers to their picks). Along the bottom, each team's five bans and five pick slots with splash art, and the draft scores between them (hidden during the scouting report).

The team that is drafting is easy to spot: the bar on top of its name plate thickens and slowly pulses (white on your turn, the team's side colour on the AI's), a chip beside its side says "Your turn", "AI's turn" or, vs Friend, the drafter's name, and the other team's plate (all but its badge) and picks are dimmed. With reduced motion turned on the bar stays but doesn't pulse. The slot being filled has a white frame and previews the hovered champion, on the AI's turns too: a pick slot says "Picking", and a ban slot's frame blinks instead (a label would cover the small champion icon). A locked-in ban is greyed and crossed out.

The middle column has the search box (a ✕ in it, or Escape, clears it), the team pool filter and the position filter, the hover line, and the champion cards. Each card shows the champion's icon and name, its pro win rate and pick rate, and one hint when there is one: a best ban and by how much, "↑ 55% vs Ahri" when it answers an enemy pick in its lane, or why it's a good pick ("Fits your team", "Comfort pick"); with no hint, "Few pro games" when pros haven't picked it on these patches. Taken champions are greyed and listed last. The grid shows whole cards only (rows fit the window) and scrolls one row at a time. During the AI's turn you can still search, filter and click champions to read their numbers in the hover line (from your team's side); there's no Lock in until it's your turn. When the AI locks in, what you selected, your search and filters and where you scrolled all stay (unless it took your champion), and the hover line never switches to the AI's champion: the AI's choice shows in its slot. While more champions are below, a "More champions ↓" cue sits at the bottom of the grid. White marks what is selected or being filled; blue and red only mark the two teams.

**Low time.** The clock sits at the top between the two teams with whose turn it is ("Your pick", "AI's ban"). At **10 seconds** left it turns red and beats once a second (on any clock, including the trading phase). At **5 seconds** on a human's turn the screen edges glow red, getting stronger each second, and the clock says what happens at 0 ("Auto-locks [champion] in N" or "Random pick in N"), and the pick slot shows a big red countdown over the champion with the same words under it. With reduced motion turned on, the colours stay and the animation stops. None of this happens on Normal, which has no clock: the clock says "No clock" and nothing is ever locked in for you.

**Hover line.** Above the champion cards, one line describes the champion being hovered (yours, or the AI's while it chooses): its icon and name, the position it's usually played in, how often it's picked and banned, up to four numbers, and on your turn the **Lock in pick** / **Lock in ban** button:

- **Pro win rate**: how often teams with it won in all pro games of the season (every team, not yours or theirs).
- **[Team] record vs it** (Pro draft vs the AI, on picks): the other team's record in games against it, e.g. "FearX record vs it 2–5" (green when they mostly lost). During ban turns (yours and the AI's, so it doesn't change while the AI bans) it switches to **[Team] record on it**, the other team's own record playing it, e.g. "LYON record on it 7–4", so you see how good they are with what you're about to ban. vs Friend: **[Team] record on it**, the drafting team's own record, e.g. "Cloud9 Kia record on it 7–3".
- **With [champion]**: its win rate alongside the one of your picks it has played with most.
- **Into [champion]**: its win rate against the enemy's champion in the lane it would take, once the enemy has one there. Pro and vs Friend with draft helpers off don't show this tile (no counter-pick information).

Good values are green with an up arrow and bad ones red with a down arrow (within 2 points of 50% they're plain). A tile with no games behind it shows a dash and says why. A champion with fewer than 20 pro games in all patches gets an "Only N pro games: rough numbers" note. The lane is the one it would take once your picks are re-fitted around it, the same fit the scoring uses. vs the AI it always looks from your side and doesn't change between pick and ban turns. vs Friend, on a ban turn it looks from the other team's side: their record with the champion, their picks, their lane. Numbers that don't fit the line are left out whole. With nothing hovered it says what to do.

**Stat panels.** The scouting columns beside the champion cards. Which panels show depends on the help level (table above); with none (Pro) the champion cards take the whole width. vs the AI each column sits under its own team, with no title: your column under your team (on the right when you're red side), the AI's column under the AI's team. vs Friend each team has its own column under its plate (blue left, red right), the same all draft and with just two things: its **Best bans** during a ban phase and its **Comfort picks**. Record lines show the team's logo ("[logo] record on it") instead of "Their".
- **Your scouting (under your team; left vs Friend):** on a pick turn **Good picks right now**, in four tabs: **Best** (the picks that would raise your draft score lead most, by how many points), **Counters** (champions that beat each of the enemy's picks, for every lane you still need and not only their latest picks: up to three per enemy pick, their latest pick first, with the matchup win rate and whom they beat; the list scrolls with a scrollbar that's always visible when it's longer than the panel), **Synergy** (champions that won most alongside your picks) and **Comfort** (your team's most played champions for open roles, with its record; Pro draft only). Up to six each. Every tab only suggests champions your team can still fit: each of your picks, and the new one, must be able to play a different lane they really play (at least 5% and 5 of their pro games there). Flex picks count both ways: with Maokai (jungle or support) the game still suggests junglers and supports, since Maokai can take whichever is left. Answers to their picks skip lanes you can't fill any more. The ⓘ next to the heading explains the chosen tab (Best, Counters, Synergy) on a click. The tab you choose stays for the whole draft. On a ban turn **Best bans**: what would raise the other team's score most if they picked it next, and by how much, counted down for champions they're unlikely to pick: their own champions count fully (more so the more they've played them), others by how often pros pick or ban them on these patches (fully from 20%). So a champion they've never played and pros rarely touch isn't suggested, however strong it looks. Under them, the **Draft score** for both teams with your five score parts by name and a bar each (no Team history in Solo queue). Point at the total or a part to see what it means and the picks behind it.
- **Their scouting (under their team; right vs Friend, headed by their logo):** **Weak against**, champions the other team has a losing record against, and **Comfort picks**, the champions they play most with their record, leaving out roles they've already filled (Solo queue: **Strongest right now** and **Most banned**). vs the AI both stay up the whole draft; vs Friend the column follows the turn (Weak against on a pick, Comfort picks on a ban) for whoever is drafting. On a pick turn, **Answers to their picks** lists the best champions into the enemy's latest picks, by lane, skipping lanes you've already filled (if you have a support, it won't suggest supports into theirs).

Clicking a champion in a panel hovers it in the grid and the hover line (clearing a search or filter that hid it). Taken champions never appear. On a short window a panel shows fewer entries, never half of one.

On the result screen, point at a row name of the Draft scores table for what that score part means, at a team's number for the picks behind it, and at "Win chance" for how the scores turn into a percentage.

**Hover, then lock in.** Clicking a champion only hovers it: it previews in the pick or ban slot you are filling. A **Lock in pick** (or **Lock in ban**) button appears on the hovered champion's card and at the end of the hover line; press either, or press Enter, to lock in. Double-clicking a champion does not lock it in, so a quick double-click can't lock in the wrong one by accident. You can hover something else until you lock in. Taken champions are greyed out and can't be hovered. If the clock runs out, the hovered champion is locked in; if nothing is hovered, a sensible random champion is chosen.

| Phase | Order |
|---|---|
| Ban phase 1 | Blue, Red, Blue, Red, Blue, Red |
| Pick phase 1 | Blue, Red, Red, Blue, Blue, Red |
| Ban phase 2 | Red, Blue, Red, Blue |
| Pick phase 2 | Red, Blue, Blue, Red |

**Picks have no lane.** As in pro play, a team picks champions in its fixed order, not by role. Your first pick isn't "top"; it's just your first champion. During the draft, each team column shows picks in order, and the slot being picked right now has a white frame.

**Ban turns.** The screen is the same as on a pick turn; the Lock in button says it's a ban. In Pro draft the team pool filter becomes **Their pool** (champions the opposing team has played), so you can see what they're good at. The AI's bans only target roles the other team still has to fill: once they've picked a bot laner, bot-only champions drop out (flex champions count by how often they play an open role).

**Filters.** In the bar above the grid: search by part of a name (any case), a position filter (All, Top, Jungle, Mid, Bot, Support; one choice) and, in Pro draft, the team pool toggle, which keeps the champions that team has played and puts its most played first. They combine, and all three reset after every lock in. If nothing matches, the grid says so and offers to clear the filters. The position filter groups champions by their **usual position**: the lane they're most played in across all games in the data. It's only a browsing aid; it doesn't decide where a champion ends up. Pro play has some surprises, like Shen mostly played support and Malphite mostly jungle.

Behind the scenes, the game fits each team's champions to the lanes pros play them in most, so the live draft score and the AI have something to work with. Players don't see these lanes until the trading phase.

## 2. Trading phase (flex swaps)

How flex swaps work in pro draft:

- **Pick order stays fixed.** Unlike solo queue, where teammates swap draft positions, pro teams pick champions in their assigned order and trade champions afterwards.
- **Trading phase deadline.** Champion swaps happen once all ten champions are locked in, and trades must finish before 20 seconds remain on the timer, so players have time to set runes and Summoner Spells. Draft VS has no runes or spells, so its trades stay open for the whole timer.

In Draft VS:

- The trading phase starts as soon as the last champion is picked and **lasts 60 seconds**.
- Lanes are revealed as a **lane face-off**: one row per lane (top to support), your champion facing theirs with the lane between, and a bar showing who has won that matchup more often (with how many games). Each champion starts in its usual role. Bans aren't shown any more.
- **Trades are open for all 60 seconds.** Click one of your champions, then another, to swap their lanes. Your champions show a **⇄ Swap** tag, and the box above the lanes says **Click two to swap** (then **Click another to swap**). You can only trade within your own team.
- Your draft score updates live above the lanes, with the change since trading began next to your Lock in. A swap updates the lane bars at once (Hard hides the bars and scores). Champions in a lane they've played fewer than 10 pro games in are tagged **off-role** (−4 points).

**Lane matchups use solo queue too.** In a Pro draft, every lane matchup number (the draft score's Lane matchups, the AI, the hover line's "Into" tile, Counters and the face-off bars) also counts Diamond+ solo queue games, each worth half a pro game, because pro lane matchups are thin.

**Every champion can be drafted.** Each draft is scored on the latest season, and pros only play part of the roster in a season. Champions with no pro picks that season (or ever) are still in the list, after the pro ones: their win rate leans on older pro games and then on solo queue games (half weight, pulled toward 50%), and their usual role comes from solo queue when pros have played them fewer than 10 times. Their cards say **Few pro games**, and the hover line says how many pro games there are. Synergy, team records and side are pro games only.
- **Lock in** when you're happy. When every human player has locked in, the game starts.
- The game starts when the clock reaches 0, or as soon as every human player has locked in.
- A notice appears in the header bar (where the turn timer was) and above the lanes; there are no pop-ups.

**vs AI:** the AI makes its trades about a second into the phase and says what it changed, above its column. On every difficulty it picks the lane arrangement that maximises the gap between the two scores, so it also plays the lane matchups. It only trades for a gain of more than half a point.

**vs Friend (one screen, one mouse):** both team panels are live at the same time. Each player can only swap their own team, so there's never a conflict, and each has their own **Lock in** button. Players take turns with the mouse inside the 40-second window; the game starts as soon as both have locked in.

## 3. Result

The final lanes are scored ([how scoring works](data.md#draft-score-and-win-chance)), a short game is simulated, and human players' scores go on the leaderboard.

In a **Pro draft**, the simulated game plays on a Summoner's Rift minimap: champions move like real pro players in their role did at that minute, gather for each fight or objective, and towers grey out as they fall. A clock and kill score sit in the corners, and the play-by-play runs alongside and follows the newest event (scroll up to read back; it stops following until you scroll back down).

**MVP and ACE.** When the game ends, each champion shows its kills/deaths/assists. The best performer on the winning team is the **MVP** (gold frame) and the best on the losing team is the **ACE** (purple frame). Performance counts kills ×3, assists ×1.5, minus deaths, plus objectives and towers taken. The leaderboard shows your MVP (if you won) or ACE (if you lost) the same way in your row's champions.

**Objectives on the map.** Like in a real game, the Drake, Void Grubs, Rift Herald, Baron and the Elder Dragon appear in their pits when they spawn and disappear when a team takes them: Drakes at 5:00 and 5 minutes after each take until a team has four (its Dragon Soul), then the Elder 6 minutes later; Grubs at 6:00 (gone at 15:00); the Herald at 15:00 (gone when Baron spawns); Baron at 25:00 and 6 minutes after each take.

**Scrub the timeline.** Drag the slider under the map (or use the arrow keys, Home/End) to go back to any earlier play and see where everyone was; clicking an event in the play-by-play jumps there too and highlights it. "Back to live" (or "Jump to end" once the game is over) returns to the latest play. See [Minimap simulation](data.md#minimap-simulation-positionsjson).

Code: draft order in [`draft.ts`](../packages/shared/src/draft.ts), provisional lanes in [`lanes.ts`](../packages/shared/src/lanes.ts), trading rules and AI trades in [`trading.ts`](../packages/shared/src/trading.ts), UI in [`Draft.tsx`](../apps/booth/src/screens/Draft.tsx).
