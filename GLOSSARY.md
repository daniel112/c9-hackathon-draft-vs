# Draft VS

A booth mini game where a player drafts League of Legends champions against an AI or a friend, gets the draft scored from match stats, and watches a short simulated game.

## Language

### Setup

**Booth game**:
The Pro draft against the AI: the path a booth visitor plays and the one the design targets first.

**Data source**:
Which set of matches the numbers come from: **Pro draft** or **Solo queue**.
_Avoid_: Mode, Pro (on its own)

**Opponent**:
Who drafts the other side: the AI or a Friend on the same screen.
_Avoid_: Local, Mode

**Help level**:
How much assistance the player sees during a draft against the AI: Normal, Hard or Pro. The AI drafts at full strength on every level.
_Avoid_: Difficulty, Opponent

**Mode** (Leaderboard column only):
How a draft was played: its help level (Normal, Hard, Pro) or Friend for two-player drafts. Elsewhere say help level or Friend.

### Draft

**Hover**:
A champion the acting player has chosen but not yet locked in, shown as a preview in the current slot.
_Avoid_: Select, preview pick

**Lock in**:
To commit a hovered champion as a pick or ban, or to commit a team's lanes at the end of the trading phase.
_Avoid_: Confirm, Ready

**Scouting report**:
The untimed pre-draft summary of both teams' comfort picks and weak matchups.
_Avoid_: Scouting (on its own)

**Stat panel**:
One of the panels in the scouting columns beside the champion cards during the draft: Good picks right now / Best bans and the draft score (yours, left), the other team's weak spots, comfort picks and answers to their picks (theirs, right).
_Avoid_: Scout panel, scouting panel, scouting report

**Comfort pick**:
A champion a team has a strong record on.

**Trading phase**:
The timed period after the last pick when a team may trade champions between its own players.
_Avoid_: Swap phase, flex swaps

**Trade**:
An exchange of champions between two players on the same team during the trading phase.
_Avoid_: Swap

### Scoring

**Draft score**:
The number a team's draft earns, shown as it builds during the draft and final on the result. It is what ranks a player on the leaderboard.
_Avoid_: Live score, rating, score lead (as a separate concept)

**Score part**:
One of the components summed into a draft score: **Champion strength**, **Lane matchups**, **Team synergy**, **Side advantage**, **Team history**.
_Avoid_: Strength, Matchups, Synergy, Side (the short forms)

**Win chance**:
The percentage chance of winning the simulated game, derived from the two draft scores.
_Avoid_: Win rate (that is a champion statistic), odds

### Result

**Simulated game**:
The short generated match played out from the two drafts after the draft ends.
_Avoid_: Sim (in player-facing text), match

**Play-by-play**:
The timed list of events in the simulated game.
