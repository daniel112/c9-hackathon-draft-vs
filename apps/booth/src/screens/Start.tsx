import { useState } from "react";
import type { Side } from "@draft-vs/shared";
import type { Mode } from "../App";
import { useLeaderboard } from "../lib/leaderboard";

export interface StartChoice {
  mode: Mode;
  nicknames: Record<Side, string>;
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "easy", label: "vs AI · Easy", hint: "Picks like a casual pro fan" },
  { id: "normal", label: "vs AI · Normal", hint: "Drafts for its own strength" },
  { id: "hard", label: "vs AI · Hard", hint: "Counters you and bans your best picks" },
  { id: "local", label: "vs Friend", hint: "Two players, one screen" },
];

const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 16);

export function Start(props: { initial?: StartChoice; onStart: (c: StartChoice) => void; onLeaderboard: () => void }) {
  const [p1, setP1] = useState(props.initial?.nicknames.blue ?? "");
  const [p2, setP2] = useState(props.initial?.nicknames.red ?? "");
  const [mode, setMode] = useState<Mode>(props.initial?.mode ?? "normal");
  const top = useLeaderboard(5, "today");

  const ok = clean(p1).length > 0 && (mode !== "local" || clean(p2).length > 0);
  const start = () =>
    ok &&
    props.onStart({
      mode,
      // nicknames.blue = player 1, nicknames.red = player 2 / AI; App maps them to real sides.
      nicknames: { blue: clean(p1), red: mode === "local" ? clean(p2) : `AI (${mode})` },
    });

  return (
    <div className="start">
      <h1>
        DRAFT <span className="accent">VS</span>
      </h1>
      <p className="tagline">Draft like the pros. Real win rates from pro League matches. Best draft wins.</p>

      <div className="panel">
        <label>
          Your name
          <input autoFocus value={p1} maxLength={16} onChange={(e) => setP1(e.target.value)} onKeyDown={(e) => e.key === "Enter" && start()} />
        </label>
        {mode === "local" && (
          <label>
            Player 2
            <input value={p2} maxLength={16} onChange={(e) => setP2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && start()} />
          </label>
        )}
        <div className="modes">
          {MODES.map((m) => (
            <button key={m.id} className={mode === m.id ? "mode active" : "mode"} onClick={() => setMode(m.id)}>
              <b>{m.label}</b>
              <small>{m.hint}</small>
            </button>
          ))}
        </div>
        <button className="primary big" disabled={!ok} onClick={start}>
          Start draft
        </button>
      </div>

      <div className="panel mini-board">
        <h3>Today's top drafts</h3>
        {top.length === 0 ? (
          <p className="muted">No drafts yet. Be the first!</p>
        ) : (
          <ol>
            {top.map((e) => (
              <li key={e.id}>
                <span>{e.nickname}</span>
                <b>{e.score.toFixed(1)}</b>
              </li>
            ))}
          </ol>
        )}
        <button className="link" onClick={props.onLeaderboard}>
          Full leaderboard →
        </button>
      </div>
    </div>
  );
}
