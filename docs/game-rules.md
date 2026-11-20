# Game rules

How a Draft VS game runs, and how it follows the pro (tournament) draft.

## 0. Start screen

- **Opponent:** AI (Easy, Normal, Hard) or a friend on the same screen.
- **Draft data:**
  - **Pro draft** uses pro matches from LCK, LEC, LTA and LCS (GRID data): the pro meta, comfort and flex picks.
  - **Solo queue draft** uses Ranked Solo/Duo games played by Diamond+ players (Riot API): what wins in high-elo ranked. It's only selectable when solo queue stats have been built on the machine (`npm run crawl-soloq`, then `npm run stats-soloq`); the card shows how many games and which dates.
  - Win rates, matchups, the role filter and the AI all use the chosen data. Each has its own leaderboard, because the scores come from different games.
- **Your team (Pro draft only):** you play as a pro team, **Cloud9 by default** (any team with at least 30 games can be chosen), against a **random pro team** picked each game. In vs AI, the AI is that team; in vs Friend, Player 2 is.
  - Scores use each team's own record (all patches). A champion your team wins with scores higher than its general win rate (pulled toward the general rate, so 2–0 counts less than 18–6).
  - **Team history** is a score line: how your team has done against the champions the other team picked.
  - Champion cards show ★ and your team's record with that champion; the tooltip adds its record against it. **Team pool** filters the list to champions your team has played.
  - The AI plays its team's comfort picks and bans yours.
- **Side:** Random (default), Blue (first pick) or Red (last pick, counter-pick). In vs Friend it's Player 1's side.
- The patch is picked at random from patches with at least 30 games in the chosen data.

## 1. Draft (bans and picks)

Pro draft order, 20 steps, 30 seconds per human turn.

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

**vs AI:** the AI makes its trades about a second into the phase and says what it changed. Easy keeps the lanes it has. Normal picks the lane arrangement that maximises its own score. Hard maximises the gap between the two scores, so it also plays the lane matchups. It only trades for a gain of more than half a point.

**vs Friend (one screen, one mouse):** both team panels are live at the same time. Each player can only swap their own team, so there's never a conflict, and each has their own **Lock in** button. Players take turns with the mouse inside the 40-second window; the game starts as soon as both have locked in.

## 3. Result

The final lanes are scored ([how scoring works](data.md#draft-score-and-win-chance)), a short game is simulated, and human players' scores go on the leaderboard.

Code: draft order in [`draft.ts`](../packages/shared/src/draft.ts), provisional lanes in [`lanes.ts`](../packages/shared/src/lanes.ts), trading rules and AI trades in [`trading.ts`](../packages/shared/src/trading.ts), UI in [`Draft.tsx`](../apps/booth/src/screens/Draft.tsx).
