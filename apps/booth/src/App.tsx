import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { StatsIndex, createRng, type DraftState, type Side, type StatsFile } from "@draft-vs/shared";
import { loadStats, playablePatches } from "./lib/stats";
import { Start, type StartChoice } from "./screens/Start";
import { Draft } from "./screens/Draft";
import { Result } from "./screens/Result";
import { Leaderboard } from "./screens/Leaderboard";
import { DataInfo, RiotNotice } from "./components/DataInfo";

export type Mode = "easy" | "normal" | "hard" | "local";

export interface Session {
  mode: Mode;
  nicknames: Record<Side, string>;
  /** side controlled by player 1 (the AI or player 2 takes the other) */
  playerSide: Side;
  patch: string;
  seed: number;
}

/** A finished draft, kept with the session it belongs to so back/forward never mixes games. */
interface Finished {
  session: Session;
  draft: DraftState;
}

/** URL paths. Browser back/forward moves between them. */
export const PATHS = { start: "/", draft: "/draft", result: "/result", board: "/leaderboard" } as const;
const IDLE_MS = 90_000;

export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [stats, setStats] = useState<StatsFile>();
  const [error, setError] = useState<string>();
  const [session, setSession] = useState<Session>();
  const [finished, setFinished] = useState<Finished>();
  const [lastChoice, setLastChoice] = useState<StartChoice>();
  /** seeds already saved to the leaderboard, so revisiting /result never saves twice */
  const savedSeeds = useRef(new Set<number>());

  useEffect(() => {
    loadStats().then(setStats, (e: Error) => setError(e.message));
  }, []);

  // Attract mode: idle on the result or leaderboard → back to start.
  useEffect(() => {
    if (location.pathname === PATHS.start || location.pathname === PATHS.draft) return;
    const home = () => navigate(PATHS.start, { replace: true });
    let t = setTimeout(home, IDLE_MS);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(home, IDLE_MS);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [location.pathname, navigate]);

  const draftIdx = useMemo(() => (stats && session ? new StatsIndex(stats, session.patch) : undefined), [stats, session]);
  const resultIdx = useMemo(
    () => (stats && finished ? new StatsIndex(stats, finished.session.patch) : undefined),
    [stats, finished],
  );

  if (error)
    return <div className="grid min-h-screen place-items-center p-4 text-center text-destructive">Could not load stats: {error}</div>;
  if (!stats) return <div className="grid min-h-screen place-items-center text-xl text-muted-foreground">Loading…</div>;

  /** `replace` for "Play again", so back from the new draft goes to start, not the old result. */
  const begin = (choice: StartChoice, replace = false) => {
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
    navigate(PATHS.draft, { replace });
  };

  /** Go back if we came from inside the app, otherwise to start. */
  const back = () => (location.key !== "default" ? navigate(-1) : navigate(PATHS.start));
  const patch =
    location.pathname === PATHS.draft ? session?.patch : location.pathname === PATHS.result ? finished?.session.patch : undefined;

  return (
    <div className="mx-auto flex min-h-screen max-w-[1400px] flex-col p-4">
      <main className="flex-1">
        <Routes>
          <Route
            path={PATHS.start}
            element={<Start initial={lastChoice} onStart={(c) => begin(c)} onLeaderboard={() => navigate(PATHS.board)} />}
          />
          <Route
            path={PATHS.draft}
            element={
              session && draftIdx ? (
                <Draft
                  key={session.seed}
                  session={session}
                  idx={draftIdx}
                  onDone={(d) => {
                    setFinished({ session, draft: d });
                    // Replace: back from the result goes to start, not into a finished draft.
                    navigate(PATHS.result, { replace: true });
                  }}
                  onQuit={back}
                />
              ) : (
                <Navigate to={PATHS.start} replace />
              )
            }
          />
          <Route
            path={PATHS.result}
            element={
              finished && resultIdx ? (
                <Result
                  key={finished.session.seed}
                  session={finished.session}
                  idx={resultIdx}
                  draft={finished.draft}
                  alreadySaved={savedSeeds.current.has(finished.session.seed)}
                  onSaved={() => savedSeeds.current.add(finished.session.seed)}
                  onAgain={() => lastChoice && begin(lastChoice, true)}
                  onLeaderboard={() => navigate(PATHS.board)}
                  onHome={() => navigate(PATHS.start)}
                />
              ) : (
                <Navigate to={PATHS.start} replace />
              )
            }
          />
          <Route path={PATHS.board} element={<Leaderboard onBack={back} champions={stats.champions} />} />
          <Route path="*" element={<Navigate to={PATHS.start} replace />} />
        </Routes>
      </main>
      <DataInfo stats={stats} patch={patch} />
      <RiotNotice />
    </div>
  );
}
