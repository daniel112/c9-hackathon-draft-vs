# Game rules

How a Draft VS game runs, and how it follows the pro (tournament) draft.

## 1. Draft (bans and picks)

Pro draft order, 20 steps, 30 seconds per human turn. If the timer runs out, a sensible champion is chosen for you.

| Phase | Order |
|---|---|
| Ban phase 1 | Blue, Red, Blue, Red, Blue, Red |
| Pick phase 1 | Blue, Red, Red, Blue, Blue, Red |
| Ban phase 2 | Red, Blue, Red, Blue |
| Pick phase 2 | Red, Blue, Blue, Red |

**Picks have no lane.** As in pro play, a team picks champions in its fixed order, not by role. Your first pick isn't "top"; it's just your first champion. During the draft, each team panel shows picks in order, and the row being picked right now pulses.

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
