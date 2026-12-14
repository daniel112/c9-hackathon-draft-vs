import { useEffect, useMemo, useRef, useState } from "react";
import * as React from "react";
import { Home, Radio, RotateCcw, Trophy } from "lucide-react";
import {
  LANES,
  scoreDraft,
  simulateGame,
  type DraftState,
  type PositionsFile,
  type ScoreBreakdown,
  type Side,
  type StatsIndex,
} from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Session } from "../App";
import { saveEntry } from "../lib/leaderboard";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { explainScore, ScorePartTip, sideText, TotalTip } from "./Draft";
import { ChampionIcon } from "../components/ChampionIcon";
import { TeamLogo } from "../components/TeamLogo";
import { Minimap } from "../components/Minimap";
import { loadPositions } from "../lib/positions";

const TICK_MS = 450;
/** Slower with the minimap, so champions have time to move between plays. */
const MAP_TICK_MS = 1100;
const ROWS: { key: keyof ScoreBreakdown; label: string }[] = [
  { key: "champStrength", label: "Champion strength" },
  { key: "laneMatchups", label: "Lane matchups" },
  { key: "synergy", label: "Team synergy" },
  { key: "side", label: "Side advantage" },
  { key: "teamHistory", label: "Team history" },
  { key: "total", label: "Draft score" },
];

/** Hover/focus target for the score explainers. */
const TIP_TARGET = "cursor-help px-1 hover:bg-selection/15 focus-visible:bg-selection/15 focus-visible:outline-none";

/**
 * A score explainer: it opens after the pointer rests about a second (so scanning the table doesn't flash it),
 * or at once on a click (where the help cursor shows). Moving away, Escape or clicking elsewhere closes it.
 * Radix closes a tooltip on pointer down and click, so the trigger's handlers stop that and open it instead.
 */
function ClickTip(props: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip delayDuration={1000} open={open} onOpenChange={setOpen}>
      {React.Children.map(props.children, (child) =>
        React.isValidElement(child) && child.type === TooltipTrigger
          ? React.cloneElement(child as React.ReactElement<React.ComponentProps<typeof TooltipTrigger>>, {
              onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
              onClick: (e: React.MouseEvent) => {
                e.preventDefault();
                setOpen(true);
              },
            })
          : child,
      )}
    </Tooltip>
  );
}

export function Result(props: {
  session: Session;
  idx: StatsIndex;
  draft: DraftState;
  /** true when this game was already saved (e.g. revisited with browser back/forward) */
  alreadySaved: boolean;
  onSaved: () => void;
  onAgain: () => void;
  onLeaderboard: () => void;
  onHome: () => void;
}) {
  const { session, idx, draft } = props;
  const teamOf = (s: Side) => (session.teamIds?.[s] ? idx.teamName(session.teamIds[s]!) : undefined);
  const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
  const result = useMemo(() => scoreDraft(idx, draft), [idx, draft]);
  const sim = useMemo(() => simulateGame(idx, draft, result.blueWinChance, session.seed), [idx, draft, result, session.seed]);
  // A revisited result shows the whole game at once instead of replaying it.
  const [shown, setShown] = useState(props.alreadySaved ? sim.events.length : 0);
  const done = shown >= sim.events.length;
  // Minimap: Pro draft only (positions come from GRID pro games).
  const [pos, setPos] = useState<PositionsFile>();
  useEffect(() => {
    if (session.source !== "pro") return;
    let live = true;
    void loadPositions().then((p) => live && setPos(p));
    return () => {
      live = false;
    };
  }, [session.source]);
  const withMap = !!pos;
  /** Scrubbed position on the minimap timeline (events played); undefined = follow the live game. */
  const [view, setView] = useState<number>();
  const mapShown = view ?? shown;

  // Play-by-play follows the newest event unless the reader scrolled up.
  const tickerRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const viewport = () => tickerRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null;
  useEffect(() => {
    const vp = viewport();
    if (!vp) return;
    const onScroll = () => {
      stick.current = vp.scrollHeight - vp.scrollTop - vp.clientHeight < 40;
    };
    vp.addEventListener("scroll", onScroll);
    return () => vp.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const vp = viewport();
    // Instant (not smooth): a smooth scroll fires mid-way scroll events that would look like the reader scrolling up.
    if (vp && stick.current && view === undefined) vp.scrollTop = vp.scrollHeight;
  }, [shown, view]);
  // When scrubbing, keep the selected event visible in the play-by-play.
  useEffect(() => {
    if (view === undefined) return;
    tickerRef.current?.querySelector(`[data-event="${view - 1}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [view]);
  const scrubTo = (n: number) => setView(!done && n >= shown ? undefined : n);

  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setShown((n) => n + 1), withMap ? MAP_TICK_MS : TICK_MS);
    return () => clearTimeout(t);
  }, [shown, done, withMap]);

  // Save once the sim finishes. Humans only (AI scores don't go on the board).
  useEffect(() => {
    if (!done || props.alreadySaved) return;
    props.onSaved();
    const humans: Side[] = session.mode === "local" ? ["blue", "red"] : [session.playerSide];
    for (const side of humans) {
      const star = sim.winner === side ? sim.mvp : sim.ace;
      const lane = LANES.findIndex((l) => star && draft.teams[side].picks[l] === star);
      void saveEntry({
        nickname: session.nicknames[side],
        score: result[side].total,
        won: sim.winner === side,
        mode: session.mode,
        source: session.source,
        patch: session.patch,
        champions: LANES.map((l) => idx.name(draft.teams[side].picks[l] ?? "")),
        matchup: teamOf(side) && teamOf(other(side)) ? `${teamOf(side)} vs ${teamOf(other(side))}` : undefined,
        teamIds:
          session.teamIds?.[side] && session.teamIds[other(side)]
            ? [session.teamIds[side]!, session.teamIds[other(side)]!]
            : undefined,
        award: lane >= 0 ? { champion: lane, kind: sim.winner === side ? "MVP" : "ACE" } : undefined,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const draftWinner: Side = result.blue.total >= result.red.total ? "blue" : "red";
  const fmt = (n: number, key: keyof ScoreBreakdown) => (key === "total" ? n.toFixed(1) : `${n >= 0 ? "+" : ""}${n.toFixed(1)}`);
  const bluePct = Math.round(result.blueWinChance * 100);
  const explain = useMemo(
    () => ({
      blue: explainScore(idx, draft, "blue", session.teamIds?.blue),
      red: explainScore(idx, draft, "red", session.teamIds?.red),
    }),
    [idx, draft, session.teamIds],
  );

  return (
    <div className="grid gap-5">
      <header className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        {(["blue", "red"] as const).map((side) => (
          <div
            key={side}
            className={cn("grid min-w-0 gap-2", side === "blue" ? "justify-items-center sm:order-1 sm:justify-items-end" : "justify-items-center sm:order-3 sm:justify-items-start")}
          >
            <h1 className={cn("flex max-w-full items-center gap-3 font-display text-4xl leading-none font-extrabold uppercase italic sm:text-5xl", sideText(side))}>
              {session.teamIds?.[side] && (
                <TeamLogo id={session.teamIds[side]} name={teamOf(side) ?? ""} className="size-10 text-sm" />
              )}
              {/* pr-1: room for the italic overhang, which truncate would otherwise clip */}
              <span className="min-w-0 truncate pr-1">{session.nicknames[side]}</span>
            </h1>
            {teamOf(side) && teamOf(side) !== session.nicknames[side] && (
              <span className="-mt-1 font-display text-xl leading-none font-bold tracking-wide text-muted-foreground uppercase">{teamOf(side)}</span>
            )}
            <div className="flex gap-1.5">
              {LANES.map((l) => {
                const c = draft.teams[side].picks[l];
                const name = c ? idx.name(c) : l;
                // After the game: each champion's K/D/A, and the MVP (best on the winning team) and ACE (best
                // on the losing team) framed with a label, as in a real game.
                const line = done ? sim.players.find((p) => p.champ === c) : undefined;
                const award = done && c ? (c === sim.mvp ? "MVP" : c === sim.ace ? "ACE" : undefined) : undefined;
                return (
                  <div key={l} className="grid justify-items-center gap-1">
                    <div
                      className={cn(
                        "relative border-2 border-transparent",
                        award === "MVP" && "border-selection",
                        award === "ACE" && "border-muted-foreground",
                      )}
                      title={line ? `${name}: ${line.kills}/${line.deaths}/${line.assists}` : name}
                    >
                      <ChampionIcon id={c} name={name} className="size-12 rounded-none text-sm" />
                      {award && (
                        <span
                          className={cn(
                            "absolute inset-x-0 -bottom-0.5 text-center font-display text-sm leading-4 font-extrabold tracking-wider text-black",
                            award === "MVP" ? "bg-selection" : "bg-muted-foreground",
                          )}
                        >
                          {award}
                        </span>
                      )}
                    </div>
                    {line && (
                      <span className="text-sm leading-none text-muted-foreground tabular-nums">
                        {line.kills}/{line.deaths}/{line.assists}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <span className="text-center font-display text-4xl font-extrabold text-muted-foreground uppercase italic sm:order-2">vs</span>
      </header>

      <div
        className={cn(
          "grid gap-4",
          withMap ? "lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)]" : "lg:grid-cols-2",
        )}
      >
        <Card className="rounded-none">
          <CardHeader>
            <h2 className="section-heading">Draft scores</h2>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead />
                  <TableHead className="section-heading text-right text-blue-side">Blue</TableHead>
                  <TableHead className="section-heading text-right text-red-side">Red</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ROWS.filter((r) => r.key !== "teamHistory" || session.teamIds).map((r) => {
                  // Rest the pointer (about a second) on a row name for what it means, or a team's number for that team's picks.
                  const cell = (side: Side) => (
                    <TableCell className={cn("text-right tabular-nums", r.key === "total" && "font-display text-4xl leading-none")}>
                      <ClickTip>
                        <TooltipTrigger asChild>
                          <span tabIndex={0} className={TIP_TARGET}>
                            {fmt(result[side][r.key], r.key)}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side={side === "blue" ? "top" : "left"} className="grid max-w-80 gap-1.5 text-left text-sm">
                          {r.key === "total" ? (
                            <TotalTip />
                          ) : (
                            <ScorePartTip label={r.label} value={result[side][r.key]} info={explain[side][r.key]} who={session.nicknames[side]} />
                          )}
                        </TooltipContent>
                      </ClickTip>
                    </TableCell>
                  );
                  return (
                    <TableRow key={r.key} className={cn("text-base", r.key === "total" && "text-lg font-bold hover:bg-transparent")}>
                      <TableCell>
                        <ClickTip>
                          <TooltipTrigger asChild>
                            <span tabIndex={0} className={cn(TIP_TARGET, "-mx-1")}>
                              {r.label}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="grid max-w-72 gap-1 text-left text-sm">
                            {r.key === "total" ? (
                              <TotalTip />
                            ) : (
                              <>
                                <b>{r.label}</b>
                                <span>{explain.blue[r.key].about}</span>
                                <span className="opacity-70">{explain.blue[r.key].how}</span>
                                <span className="italic opacity-70">Point at a team's number for its picks.</span>
                              </>
                            )}
                          </TooltipContent>
                        </ClickTip>
                      </TableCell>
                      {cell("blue")}
                      {cell("red")}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="grid gap-1.5">
              <div className="flex items-end justify-between font-semibold tabular-nums">
                <span className="font-display text-4xl leading-none font-bold text-blue-side">{bluePct}%</span>
                <ClickTip>
                  <TooltipTrigger asChild>
                    <span tabIndex={0} className={cn(TIP_TARGET, "text-muted-foreground")}>
                      Win chance
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="grid max-w-72 gap-1 text-left text-sm">
                    <b>Win chance</b>
                    <span>
                      From the gap between the two draft scores ({result.blue.total.toFixed(1)} vs {result.red.total.toFixed(1)}, a{" "}
                      {Math.abs(result.blue.total - result.red.total).toFixed(1)}-point gap).
                    </span>
                    <span className="opacity-70">
                      Equal scores are 50/50; a 20-point lead is about 73%, and the curve flattens so no draft is a sure win. The simulated game
                      uses this chance.
                    </span>
                  </TooltipContent>
                </ClickTip>
                <span className="font-display text-4xl leading-none font-bold text-red-side">{100 - bluePct}%</span>
              </div>
              <div className="h-3 overflow-hidden bg-red-side">
                <div className="h-full bg-blue-side transition-[width] duration-700" style={{ width: `${bluePct}%` }} />
              </div>
            </div>
            <p className="text-muted-foreground">
              Best draft: <b className={sideText(draftWinner)}>{session.nicknames[draftWinner]}</b>
            </p>
          </CardContent>
        </Card>

        {withMap && pos && (
          <Card className="gap-3 rounded-none py-4 lg:col-span-2 lg:row-start-1 xl:col-span-1 xl:col-start-2">
            <CardContent className="mx-auto w-full max-w-[640px] px-4">
              <Minimap pos={pos} draft={draft} events={sim.events} shown={mapShown} seed={session.seed} idx={idx} />
              {/* timeline scrubber: drag back to see where everyone was at an earlier play */}
              <div className="mt-3 grid gap-1.5">
                <Slider
                  min={0}
                  max={Math.max(1, shown)}
                  step={1}
                  value={[mapShown]}
                  onValueChange={([v]) => scrubTo(v ?? 0)}
                  aria-label="Game timeline"
                  // White, not the brand blue: blue on this screen means the blue team.
                  className="[&_[data-slot=slider-range]]:bg-selection [&_[data-slot=slider-thumb]]:border-selection"
                  disabled={shown === 0}
                />
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span className="min-w-0 truncate">
                    {mapShown === 0 ? (
                      "Game start"
                    ) : (
                      <>
                        <b className="text-foreground tabular-nums">{sim.events[mapShown - 1]!.minute}'</b> {sim.events[mapShown - 1]!.text}
                      </>
                    )}
                  </span>
                  {view !== undefined && (
                    <Button variant="secondary" className="shrink-0 rounded-none" onClick={() => setView(undefined)}>
                      <Radio data-icon="inline-start" /> {done ? "Jump to end" : "Back to live"}
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card className="rounded-none">
          <CardHeader>
            <h2 className="section-heading">Simulated game</h2>
            {withMap && <CardDescription>Click a play to see that moment on the map.</CardDescription>}
          </CardHeader>
          <CardContent className="grid gap-3">
            <div ref={tickerRef}>
            <ScrollArea className="h-[46vh] pr-3">
              <ol className="grid gap-1">
                {sim.events.slice(0, shown).map((e, i) => (
                  <li
                    key={i}
                    data-event={i}
                    onClick={withMap ? () => scrubTo(i + 1) : undefined}
                    className={cn(
                      "border-l-2 bg-muted/40 px-3 py-1.5 text-sm",
                      e.side === "blue" ? "border-blue-side" : "border-red-side",
                      view !== undefined && i === view - 1
                        ? "bg-selection/15 ring-2 ring-selection ring-inset"
                        : withMap && "hover:bg-muted",
                      withMap && "cursor-pointer",
                    )}
                  >
                    <span className="mr-2 text-muted-foreground tabular-nums">{e.minute}'</span>
                    {e.text}
                  </li>
                ))}
              </ol>
            </ScrollArea>
            </div>
            {done && (
              <div
                className={cn(
                  "grid gap-1 border p-3 text-center",
                  sim.winner === "blue" ? "border-blue-side/50 bg-blue-side/10 text-blue-side" : "border-red-side/50 bg-red-side/10 text-red-side",
                )}
              >
                <span className="font-display text-3xl leading-none font-extrabold uppercase italic">{session.nicknames[sim.winner]} wins</span>
                <span className="text-foreground tabular-nums">
                  {sim.durationMin} min · {sim.kills.blue}–{sim.kills.red} kills
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap justify-center gap-3">
        <Button size="action" onClick={props.onAgain} disabled={!done}>
          <RotateCcw data-icon="inline-start" /> Play again
        </Button>
        <Button size="action" variant="secondary" onClick={props.onLeaderboard}>
          <Trophy data-icon="inline-start" /> Leaderboard
        </Button>
        <Button size="action" variant="ghost" onClick={props.onHome}>
          <Home data-icon="inline-start" /> Home
        </Button>
      </div>
    </div>
  );
}
