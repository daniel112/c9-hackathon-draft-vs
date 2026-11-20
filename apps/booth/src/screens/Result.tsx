import { useEffect, useMemo, useState } from "react";
import { Home, RotateCcw, Trophy } from "lucide-react";
import { LANES, scoreDraft, simulateGame, type DraftState, type ScoreBreakdown, type Side, type StatsIndex } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Session } from "../App";
import { saveEntry } from "../lib/leaderboard";
import { sideText } from "./Draft";
import { ChampionIcon } from "../components/ChampionIcon";
import { TeamLogo } from "../components/TeamLogo";

const TICK_MS = 450;
const ROWS: { key: keyof ScoreBreakdown; label: string }[] = [
  { key: "champStrength", label: "Champion strength" },
  { key: "laneMatchups", label: "Lane matchups" },
  { key: "synergy", label: "Team synergy" },
  { key: "side", label: "Side advantage" },
  { key: "teamHistory", label: "Team history" },
  { key: "total", label: "Draft score" },
];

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

  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setShown((n) => n + 1), TICK_MS);
    return () => clearTimeout(t);
  }, [shown, done]);

  // Save once the sim finishes. Humans only (AI scores don't go on the board).
  useEffect(() => {
    if (!done || props.alreadySaved) return;
    props.onSaved();
    const humans: Side[] = session.mode === "local" ? ["blue", "red"] : [session.playerSide];
    for (const side of humans) {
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
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const draftWinner: Side = result.blue.total >= result.red.total ? "blue" : "red";
  const fmt = (n: number, key: keyof ScoreBreakdown) => (key === "total" ? n.toFixed(1) : `${n >= 0 ? "+" : ""}${n.toFixed(1)}`);
  const bluePct = Math.round(result.blueWinChance * 100);

  return (
    <div className="grid gap-5">
      <header className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        {(["blue", "red"] as const).map((side) => (
          <div
            key={side}
            className={cn("grid gap-2", side === "blue" ? "justify-items-center sm:order-1 sm:justify-items-end" : "justify-items-center sm:order-3 sm:justify-items-start")}
          >
            <h1 className={cn("flex items-center gap-3 font-heading text-3xl font-bold sm:text-4xl", sideText(side))}>
              {session.teamIds?.[side] && (
                <TeamLogo id={session.teamIds[side]} name={teamOf(side) ?? ""} className="size-10 text-xs" />
              )}
              {session.nicknames[side]}
            </h1>
            {teamOf(side) && teamOf(side) !== session.nicknames[side] && (
              <span className="-mt-2 text-sm text-muted-foreground">{teamOf(side)}</span>
            )}
            <div className="flex gap-1.5">
              {LANES.map((l) => {
                const c = draft.teams[side].picks[l];
                const name = c ? idx.name(c) : l;
                return <ChampionIcon key={l} id={c} name={name} className="size-12" />;
              })}
            </div>
          </div>
        ))}
        <span className="text-center text-2xl font-bold text-muted-foreground sm:order-2">vs</span>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Draft scores</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead />
                  <TableHead className="text-right text-blue-side">Blue</TableHead>
                  <TableHead className="text-right text-red-side">Red</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ROWS.filter((r) => r.key !== "teamHistory" || session.teamIds).map((r) => (
                  <TableRow key={r.key} className={cn(r.key === "total" && "text-lg font-bold hover:bg-transparent")}>
                    <TableCell>{r.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(result.blue[r.key], r.key)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(result.red[r.key], r.key)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="grid gap-1.5">
              <div className="flex justify-between text-sm font-semibold tabular-nums">
                <span className="text-blue-side">{bluePct}%</span>
                <span className="text-muted-foreground">win chance</span>
                <span className="text-red-side">{100 - bluePct}%</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-red-side">
                <div className="h-full bg-blue-side transition-[width] duration-700" style={{ width: `${bluePct}%` }} />
              </div>
            </div>
            <p className="text-muted-foreground">
              Best draft: <b className={sideText(draftWinner)}>{session.nicknames[draftWinner]}</b>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Simulated game</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <ScrollArea className="h-[46vh] pr-3">
              <ol className="grid gap-1">
                {sim.events.slice(0, shown).map((e, i) => (
                  <li
                    key={i}
                    className={cn(
                      "border-l-2 bg-muted/40 px-3 py-1.5 text-sm",
                      e.side === "blue" ? "border-blue-side" : "border-red-side",
                    )}
                  >
                    <span className="mr-2 text-muted-foreground tabular-nums">{e.minute}'</span>
                    {e.text}
                  </li>
                ))}
              </ol>
            </ScrollArea>
            {done && (
              <div
                className={cn(
                  "rounded-lg border p-3 text-center text-lg font-bold",
                  sim.winner === "blue" ? "border-blue-side/50 bg-blue-side/10 text-blue-side" : "border-red-side/50 bg-red-side/10 text-red-side",
                )}
              >
                {session.nicknames[sim.winner]} wins in {sim.durationMin} min ({sim.kills.blue}–{sim.kills.red} kills)
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap justify-center gap-3">
        <Button size="lg" className="h-12 px-6 text-lg font-bold" onClick={props.onAgain} disabled={!done}>
          <RotateCcw data-icon="inline-start" /> Play again
        </Button>
        <Button size="lg" variant="outline" className="h-12 px-5" onClick={props.onLeaderboard}>
          <Trophy data-icon="inline-start" /> Leaderboard
        </Button>
        <Button size="lg" variant="ghost" className="h-12 px-5" onClick={props.onHome}>
          <Home data-icon="inline-start" /> Home
        </Button>
      </div>
    </div>
  );
}
