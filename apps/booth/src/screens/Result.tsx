import { useEffect, useMemo, useRef, useState } from "react";
import { LANES, scoreDraft, simulateGame, type DraftState, type ScoreBreakdown, type Side, type StatsIndex } from "@draft-vs/shared";
import type { Session } from "../App";
import { saveEntry } from "../lib/leaderboard";

const TICK_MS = 450;
const ROWS: { key: keyof ScoreBreakdown; label: string }[] = [
  { key: "champStrength", label: "Champion strength" },
  { key: "laneMatchups", label: "Lane matchups" },
  { key: "synergy", label: "Team synergy" },
  { key: "side", label: "Side advantage" },
  { key: "total", label: "Draft score" },
];

export function Result(props: {
  session: Session;
  idx: StatsIndex;
  draft: DraftState;
  onAgain: () => void;
  onLeaderboard: () => void;
  onHome: () => void;
}) {
  const { session, idx, draft } = props;
  const result = useMemo(() => scoreDraft(idx, draft), [idx, draft]);
  const sim = useMemo(() => simulateGame(idx, draft, result.blueWinChance, session.seed), [idx, draft, result, session.seed]);
  const [shown, setShown] = useState(0);
  const saved = useRef(false);
  const done = shown >= sim.events.length;

  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setShown((n) => n + 1), TICK_MS);
    return () => clearTimeout(t);
  }, [shown, done]);

  // Save once the sim finishes. Humans only (AI scores don't go on the board).
  useEffect(() => {
    if (!done || saved.current) return;
    saved.current = true;
    const humans: Side[] = session.mode === "local" ? ["blue", "red"] : [session.playerSide];
    for (const side of humans) {
      void saveEntry({
        nickname: session.nicknames[side],
        score: result[side].total,
        won: sim.winner === side,
        mode: session.mode,
        patch: session.patch,
        champions: LANES.map((l) => idx.name(draft.teams[side].picks[l] ?? "")),
      });
    }
  }, [done, session, result, sim, draft, idx]);

  const draftWinner: Side = result.blue.total >= result.red.total ? "blue" : "red";
  const fmt = (n: number, key: keyof ScoreBreakdown) => (key === "total" ? n.toFixed(1) : `${n >= 0 ? "+" : ""}${n.toFixed(1)}`);

  return (
    <div className="result">
      <h1>
        <span className="blue">{session.nicknames.blue}</span> vs <span className="red">{session.nicknames.red}</span>
      </h1>

      <div className="result-body">
        <section className="panel">
          <h2>Draft scores</h2>
          <table className="breakdown">
            <thead>
              <tr>
                <th />
                <th className="blue">Blue</th>
                <th className="red">Red</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.key} className={r.key === "total" ? "total" : ""}>
                  <td>{r.label}</td>
                  <td>{fmt(result.blue[r.key], r.key)}</td>
                  <td>{fmt(result.red[r.key], r.key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="winbar">
            <div className="blue-fill" style={{ width: `${result.blueWinChance * 100}%` }} />
          </div>
          <p>
            Best draft: <b className={draftWinner}>{session.nicknames[draftWinner]}</b> · Blue wins{" "}
            {(result.blueWinChance * 100).toFixed(0)}% of simulated games
          </p>
        </section>

        <section className="panel ticker">
          <h2>Simulated game</h2>
          <ol>
            {sim.events.slice(0, shown).map((e, i) => (
              <li key={i} className={e.side}>
                <span className="min">{e.minute}'</span> {e.text}
              </li>
            ))}
          </ol>
          {done && (
            <div className={`banner ${sim.winner}`}>
              {session.nicknames[sim.winner]} wins in {sim.durationMin} min ({sim.kills.blue}–{sim.kills.red} kills)
            </div>
          )}
        </section>
      </div>

      <div className="actions">
        <button className="primary big" onClick={props.onAgain} disabled={!done}>
          Play again
        </button>
        <button onClick={props.onLeaderboard}>Leaderboard</button>
        <button className="link" onClick={props.onHome}>
          Home
        </button>
      </div>
    </div>
  );
}
