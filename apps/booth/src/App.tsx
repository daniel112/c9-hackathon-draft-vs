import { useEffect, useMemo, useState } from "react";
import { StatsIndex, createRng, type DraftState, type Side, type StatsFile } from "@draft-vs/shared";
import { loadStats, playablePatches } from "./lib/stats";
import { Start, type StartChoice } from "./screens/Start";
import { Draft } from "./screens/Draft";
import { Result } from "./screens/Result";
import { Leaderboard } from "./screens/Leaderboard";

export type Mode = "easy" | "normal" | "hard" | "local";

export interface Session {
  mode: Mode;
  nicknames: Record<Side, string>;
  /** side controlled by player 1 (the AI or player 2 takes the other) */
  playerSide: Side;
  patch: string;
  seed: number;
}

type Screen = "start" | "draft" | "result" | "board";
const IDLE_MS = 90_000;

export function App() {
  const [stats, setStats] = useState<StatsFile>();
  const [error, setError] = useState<string>();
  const [screen, setScreen] = useState<Screen>("start");
  const [session, setSession] = useState<Session>();
  const [finalDraft, setFinalDraft] = useState<DraftState>();
  const [lastChoice, setLastChoice] = useState<StartChoice>();

  useEffect(() => {
    loadStats().then(setStats, (e: Error) => setError(e.message));
  }, []);

  // Attract mode: idle on any screen except the draft → back to start.
  useEffect(() => {
    if (screen === "draft" || screen === "start") return;
    let t = setTimeout(() => setScreen("start"), IDLE_MS);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(() => setScreen("start"), IDLE_MS);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [screen]);

  const idx = useMemo(() => (stats && session ? new StatsIndex(stats, session.patch) : undefined), [stats, session]);

  if (error) return <div className="center error">Could not load stats: {error}</div>;
  if (!stats) return <div className="center">Loading…</div>;

  const begin = (choice: StartChoice) => {
    const rng = createRng();
    const patches = playablePatches(stats);
    setLastChoice(choice);
    const playerSide: Side = rng.next() < 0.5 ? "blue" : "red";
    const otherSide: Side = playerSide === "blue" ? "red" : "blue";
    setSession({
      mode: choice.mode,
      // StartChoice uses blue = player 1, red = player 2 / AI; map them onto the random sides.
      nicknames: { [playerSide]: choice.nicknames.blue, [otherSide]: choice.nicknames.red } as Record<Side, string>,
      playerSide,
      patch: rng.pick(patches.length ? patches : stats.patches),
      seed: rng.seed,
    });
    setFinalDraft(undefined);
    setScreen("draft");
  };

  return (
    <div className="app">
      {screen === "start" && <Start initial={lastChoice} onStart={begin} onLeaderboard={() => setScreen("board")} />}
      {screen === "draft" && session && idx && (
        <Draft
          key={session.seed}
          session={session}
          idx={idx}
          onDone={(d) => {
            setFinalDraft(d);
            setScreen("result");
          }}
          onQuit={() => setScreen("start")}
        />
      )}
      {screen === "result" && session && idx && finalDraft && (
        <Result
          session={session}
          idx={idx}
          draft={finalDraft}
          onAgain={() => lastChoice && begin(lastChoice)}
          onLeaderboard={() => setScreen("board")}
          onHome={() => setScreen("start")}
        />
      )}
      {screen === "board" && <Leaderboard onBack={() => setScreen("start")} />}
    </div>
  );
}
