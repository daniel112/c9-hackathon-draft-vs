import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { StatsIndex, createRng, type ChampionInfo, type DraftState, type Side, type StatsFile } from "@draft-vs/shared";
import { loadStats, playablePatches, type DataSource, type LoadedStats } from "./lib/stats";
import { Start, type StartChoice } from "./screens/Start";
import { Draft } from "./screens/Draft";
import { Result } from "./screens/Result";
import { Leaderboard } from "./screens/Leaderboard";
import { Clash } from "./screens/Clash"; // TEMPORARY: Clash mode
import { DataInfo, RiotNotice } from "./components/DataInfo";

export type Mode = "easy" | "normal" | "hard" | "local";

export interface Session {
  mode: Mode;
  nicknames: Record<Side, string>;
  /** side controlled by player 1 (the AI or player 2 takes the other) */
  playerSide: Side;
  /** Pro draft (GRID) or solo queue draft (Riot API) */
  source: DataSource;
  /** Pro draft: the pro team each side plays as (player 1's choice vs a random team, or player 2's choice vs Friend) */
  teamIds?: Partial<Record<Side, string>>;
  patch: string;
  seed: number;
  /** vs Friend: ban suggestions and counter-pick info (default on). Synergy picks always show. */
  helpers?: boolean;
}

/** A finished draft, kept with the session it belongs to so back/forward never mixes games. */
interface Finished {
  session: Session;
  draft: DraftState;
}

/** URL paths. Browser back/forward moves between them. */
export const PATHS = { start: "/", draft: "/draft", result: "/result", board: "/leaderboard", clash: "/clash" } as const;
const IDLE_MS = 90_000;

export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [stats, setStats] = useState<LoadedStats>();
  const [error, setError] = useState<string>();
  const [session, setSession] = useState<Session>();
  const [finished, setFinished] = useState<Finished>();
  const [lastChoice, setLastChoice] = useState<StartChoice>();
  /** seeds already saved to the leaderboard, so revisiting /result never saves twice */
  const savedSeeds = useRef(new Set<number>());

  useEffect(() => {
    loadStats().then(setStats, (e: Error) => setError(e.message));
  }, []);

  // Attract mode: idle on the result or leaderboard → back to start. Clash is a scouting tool, not
  // part of the booth loop (and a scout can take ~2 min with no input), so it never times out.
  useEffect(() => {
    const p = location.pathname;
    if (p === PATHS.start || p === PATHS.draft || p === PATHS.clash) return;
    const home = () => navigate(PATHS.start, { replace: true });
    let t = setTimeout(home, IDLE_MS);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(home, IDLE_MS);
    };
    // Scrolling and moving the mouse count as activity too (reading the result or leaderboard).
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"] as const;
    for (const e of events) window.addEventListener(e, reset, { passive: true });
    return () => {
      clearTimeout(t);
      for (const e of events) window.removeEventListener(e, reset);
    };
  }, [location.pathname, navigate]);

  const statsFor = (source: DataSource): StatsFile | undefined => (source === "soloq" ? stats?.soloq : stats?.pro);
  const draftIdx = useMemo(() => {
    const s = session && statsFor(session.source);
    return s && session ? new StatsIndex(s, session.patch) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, session]);
  const resultIdx = useMemo(() => {
    const s = finished && statsFor(finished.session.source);
    return s && finished ? new StatsIndex(s, finished.session.patch) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, finished]);
  /** Most-played pro champions, for the start screen's splash art. */
  const heroChampions = useMemo(() => {
    const games = new Map<string, number>();
    for (const r of stats?.pro.champLane ?? []) games.set(r.champ, (games.get(r.champ) ?? 0) + r.games);
    return [...games].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([c]) => c);
  }, [stats]);
  /** Every champion from both sources, for leaderboard icons. */
  const allChampions = useMemo<ChampionInfo[]>(
    () => [...(stats?.pro.champions ?? []), ...(stats?.soloq?.champions ?? [])],
    [stats],
  );

  if (error)
    return <div className="grid min-h-screen place-items-center p-4 text-center text-destructive">Could not load stats: {error}</div>;
  if (!stats) return <div className="grid min-h-screen place-items-center text-xl text-muted-foreground">Loading…</div>;

  /** `replace` for "Play again", so back from the new draft goes to start, not the old result. */
  const begin = (choice: StartChoice, replace = false) => {
    const rng = createRng();
    const source: DataSource = choice.source === "soloq" && stats.soloq ? "soloq" : "pro";
    const data = statsFor(source)!;
    const patches = playablePatches(data);
    setLastChoice(choice);
    // Player 1's side: chosen, or a coin flip. (Always roll so the seed sequence stays the same.)
    const coin: Side = rng.next() < 0.5 ? "blue" : "red";
    const playerSide: Side = choice.side === "random" ? coin : choice.side;
    const otherSide: Side = playerSide === "blue" ? "red" : "blue";
    // Pro draft: you play as your chosen team (Cloud9 by default) against a random pro team
    // (vs Friend: player 2's chosen team, if they picked one).
    let teamIds: Session["teamIds"];
    let nicknames = choice.nicknames;
    if (source === "pro") {
      const teams = playableTeams(data);
      const mine = choice.team && teams.some((t) => t.id === choice.team) ? choice.team : defaultTeam(data);
      const others = teams.filter((t) => t.id !== mine);
      if (mine && others.length) {
        // Always roll (keeps the seed sequence the same); vs Friend, player 2's chosen team wins over it.
        const rolled = rng.pick(others);
        const chosen = choice.mode === "local" ? others.find((t) => t.id === choice.team2) : undefined;
        const opponent = chosen ?? rolled;
        teamIds = { [playerSide]: mine, [otherSide]: opponent.id };
        if (choice.mode !== "local") nicknames = { ...nicknames, red: opponent.name };
      }
    }
    setSession({
      mode: choice.mode,
      // StartChoice uses blue = player 1, red = player 2 / AI; map them onto the random sides.
      nicknames: { [playerSide]: nicknames.blue, [otherSide]: nicknames.red } as Record<Side, string>,
      teamIds,
      playerSide,
      source,
      patch: rng.pick(patches.length ? patches : data.patches),
      seed: rng.seed,
      helpers: choice.mode === "local" ? choice.helpers !== false : undefined,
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
            element={<Start
                initial={lastChoice}
                soloqInfo={stats.soloq && soloqSummary(stats.soloq)}
                proInfo={proSummary(stats.pro)}
                proDates={proDates(stats.pro)}
                teams={playableTeams(stats.pro)}
                heroChampions={heroChampions}
                defaultTeam={defaultTeam(stats.pro)}
                onStart={(c) => begin(c)}
                onLeaderboard={() => navigate(PATHS.board)}
                onClash={() => navigate(PATHS.clash)}
              />}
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
          <Route path={PATHS.board} element={<Leaderboard onBack={back} champions={allChampions} initialSource={lastChoice?.source} />} />
          {/* TEMPORARY: Clash mode */}
          <Route path={PATHS.clash} element={<Clash onBack={back} stats={stats} />} />
          <Route path="*" element={<Navigate to={PATHS.start} replace />} />
        </Routes>
      </main>
      <DataInfo
        stats={stats}
        source={location.pathname === PATHS.result ? finished?.session.source : location.pathname === PATHS.draft ? session?.source : undefined}
        patch={patch}
      />
      <RiotNotice />
    </div>
  );
}

/** "1,000 NA games · Nov 5–19" style summary for the start screen. */
function soloqSummary(s: StatsFile): string {
  const i = s.sourceInfo ?? {};
  const region = String(i.platform ?? "").replace(/\d+$/, "").toUpperCase();
  const fmt = (d: unknown) =>
    typeof d === "string" && d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const range = i.from && i.to ? ` · ${fmt(i.from)}–${fmt(i.to)}` : "";
  return `${s.totalGames.toLocaleString()} ${region} games${range}`;
}

/** Teams with enough games to have a real champion history. */
export const playableTeams = (s: StatsFile) =>
  (s.teams ?? []).filter((t) => t.games >= 30).sort((a, b) => a.name.localeCompare(b.name));

/** Cloud9 if it's in the data, else the team with the most games. */
export function defaultTeam(s: StatsFile): string | undefined {
  const teams = playableTeams(s);
  return (teams.find((t) => /cloud9/i.test(t.name)) ?? [...teams].sort((a, b) => b.games - a.games)[0])?.id;
}

/** "2025 & 2026 seasons · 1,720 games" for the Pro draft option (exact dates in proDates). */
function proSummary(s: StatsFile): string {
  const seasons = String(s.sourceInfo?.seasons ?? "").replace("–", " & ");
  return [seasons && `${seasons} seasons`, `${s.totalGames.toLocaleString()} games`].filter(Boolean).join(" · ");
}

/** "Jan 15, 2025 – Oct 13, 2026" */
export function proDates(s: StatsFile): string | undefined {
  const i = s.sourceInfo ?? {};
  const day = (d: unknown) =>
    typeof d === "string" && d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  return i.from && i.to ? `${day(i.from)} – ${day(i.to)}` : undefined;
}
