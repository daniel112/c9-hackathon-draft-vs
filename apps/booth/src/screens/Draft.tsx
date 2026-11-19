import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import {
  DRAFT_ORDER,
  LANES,
  aiMove,
  applyAction,
  createRng,
  currentStep,
  isDraftDone,
  newDraft,
  openLanes,
  scoreDraft,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  type StatsIndex,
} from "@draft-vs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Session } from "../App";

const TURN_SECONDS = 30;
const AI_DELAY_MS = 900;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const initials = (name: string) => name.replace(/[^A-Za-z ]/g, "").split(" ").map((w) => w[0]).join("").slice(0, 2);
export const sideText = (s: Side) => (s === "blue" ? "text-blue-side" : "text-red-side");

export function Draft(props: { session: Session; idx: StatsIndex; onDone: (d: DraftState) => void; onQuit: () => void }) {
  const { session, idx } = props;
  const rng = useMemo(() => createRng(session.seed), [session.seed]);
  const [draft, setDraft] = useState(() => newDraft(session.patch, session.playerSide));
  const [query, setQuery] = useState("");
  const [lane, setLane] = useState<Lane | "auto">("auto");
  const [timeLeft, setTimeLeft] = useState(TURN_SECONDS);

  const step = currentStep(draft);
  const isAiTurn = !!step && session.mode !== "local" && step.side !== session.playerSide;
  const pool = useMemo(() => idx.pool(), [idx]);
  const live = scoreDraft(idx, draft);

  const act = (champ: ChampId, chosenLane?: Lane) => {
    if (!step) return;
    let pickLane: Lane | undefined;
    if (step.type === "pick") {
      const open = openLanes(draft, step.side);
      pickLane = chosenLane && open.includes(chosenLane) ? chosenLane : idx.bestLane(champ, open);
    }
    const next = applyAction(draft, champ, pickLane);
    setDraft(next);
    setLane("auto");
    setQuery("");
    setTimeLeft(TURN_SECONDS);
    if (isDraftDone(next)) setTimeout(() => props.onDone(next), 600);
  };

  // AI turn
  useEffect(() => {
    if (!isAiTurn || session.mode === "local") return;
    const t = setTimeout(() => {
      const m = aiMove(idx, draft, session.mode as "easy" | "normal" | "hard", rng);
      act(m.champ, m.lane);
    }, AI_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, isAiTurn]);

  // Human turn timer: on timeout, auto-pick a sensible champion.
  useEffect(() => {
    if (!step || isAiTurn) return;
    if (timeLeft <= 0) {
      const m = aiMove(idx, draft, "easy", rng);
      act(m.champ, m.lane);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, step, isAiTurn]);

  const enemyOf = (s: Side): Side => (s === "blue" ? "red" : "blue");
  const visible = pool.filter((c) => idx.name(c).toLowerCase().includes(query.toLowerCase()));
  const open = step ? openLanes(draft, step.side) : [];
  const enemyPicks = step ? draft.teams[enemyOf(step.side)].picks : {};

  /** Hint for the current picker: matchup vs the enemy already in the lane this champ would go to. */
  const hint = (c: ChampId) => {
    if (!step || step.type !== "pick") return null;
    const l = lane !== "auto" && open.includes(lane) ? lane : idx.bestLane(c, open);
    const opp = l ? enemyPicks[l] : undefined;
    if (!l || !opp) return null;
    const m = idx.laneMatchup(l, c, opp);
    if (m.games < 1) return null;
    return m.wr >= 0.5 ? (
      <span className="text-good">▲ vs {idx.name(opp)}</span>
    ) : (
      <span className="text-bad">▼ vs {idx.name(opp)}</span>
    );
  };

  return (
    <div className="grid gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Badge variant="outline" className="h-7 px-3 text-sm">
          Patch {session.patch}
        </Badge>

        <div
          className={cn(
            "min-w-[min(420px,100%)] rounded-lg border bg-card px-4 py-2",
            step?.side === "blue" && "border-blue-side/60",
            step?.side === "red" && "border-red-side/60",
          )}
        >
          {step ? (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-4 text-lg">
                <span>
                  <b className={sideText(step.side)}>{session.nicknames[step.side]}</b>{" "}
                  <span className="font-semibold">{step.type === "ban" ? "BAN" : "PICK"}</span>
                  <span className="ml-2 text-sm text-muted-foreground">
                    step {draft.step + 1}/{DRAFT_ORDER.length}
                  </span>
                </span>
                {isAiTurn ? (
                  <span className="text-sm text-muted-foreground">thinking…</span>
                ) : (
                  <span className={cn("font-bold tabular-nums", timeLeft <= 5 ? "text-bad" : "text-primary")}>{timeLeft}s</span>
                )}
              </div>
              {!isAiTurn && <Progress value={(timeLeft / TURN_SECONDS) * 100} className="h-1" />}
            </div>
          ) : (
            <span className="text-lg font-semibold">Draft complete!</span>
          )}
        </div>

        <Button variant="ghost" onClick={props.onQuit}>
          <X data-icon="inline-start" /> Quit
        </Button>
      </header>

      <div className="grid gap-3 lg:grid-cols-[230px_1fr_230px]">
        <TeamPanel side="blue" draft={draft} idx={idx} name={session.nicknames.blue} score={live.blue.total} />

        <Card className="gap-3 py-3">
          <CardContent className="grid gap-3 px-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-10 pl-9"
                placeholder="Search champion…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={isAiTurn || !step}
              />
            </div>
            {step?.type === "pick" && !isAiTurn && (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={lane}
                onValueChange={(v) => v && setLane(v as Lane | "auto")}
                className="flex-wrap"
              >
                <ToggleGroupItem value="auto" className="data-[state=on]:border-primary data-[state=on]:bg-accent">
                  Auto lane
                </ToggleGroupItem>
                {LANES.map((l) => (
                  <ToggleGroupItem
                    key={l}
                    value={l}
                    disabled={!open.includes(l)}
                    className="capitalize data-[state=on]:border-primary data-[state=on]:bg-accent"
                  >
                    {l}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                <b className="text-foreground">Win</b> how often teams with this champion won
              </span>
              <span>
                <b className="text-foreground">Picked</b> share of pro games it was picked in
              </span>
              <span>
                <span className="text-good">▲</span>/<span className="text-bad">▼</span> wins / loses vs the enemy in that lane
              </span>
              <span className="text-muted-foreground/70">Recent pro games, patch {session.patch} and the 4 before</span>
            </p>
            <ScrollArea className="h-[66vh] pr-3">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
                {visible.map((c) => {
                  const taken = draft.taken.includes(c);
                  const games = idx.games(c);
                  const lowData = games < 10;
                  return (
                    <Tooltip key={c}>
                      <TooltipTrigger asChild>
                    <button
                      disabled={taken || isAiTurn || !step}
                      onClick={() => act(c, lane === "auto" ? undefined : lane)}
                      className={cn(
                        "relative grid justify-items-center gap-0.5 rounded-lg border bg-background px-1 py-2 text-center transition-colors",
                        "enabled:hover:border-primary enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        "disabled:cursor-default",
                        taken && "opacity-30 grayscale",
                        !taken && (isAiTurn || !step) && "opacity-60",
                      )}
                    >
                      <div className="mb-1 grid size-11 place-items-center rounded-full bg-secondary font-bold">
                        {initials(idx.name(c))}
                      </div>
                      <div className="text-sm leading-tight font-semibold">{idx.name(c)}</div>
                      <div className="text-[0.7rem] text-muted-foreground">
                        Win {pct(idx.winRate(c))} · Picked {pct(idx.pickRate(c))}
                      </div>
                      <div className="min-h-4 text-[0.7rem]">{hint(c)}</div>
                      {lowData && (
                        <Badge variant="outline" className="absolute top-1 right-1 h-4 px-1 text-[0.55rem] text-muted-foreground">
                          low data
                        </Badge>
                      )}
                    </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="grid gap-0.5 text-left">
                        <b>{idx.name(c)}</b>
                        <span>~{Math.max(1, Math.round(games))} recent pro games</span>
                        <span>Banned in {pct(idx.banRate(c))} of games</span>
                        {lowData && <span>Few games, so its win rate is pulled toward 50%</span>}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <TeamPanel side="red" draft={draft} idx={idx} name={session.nicknames.red} score={live.red.total} />
      </div>
    </div>
  );
}

function TeamPanel(props: { side: Side; draft: DraftState; idx: StatsIndex; name: string; score: number }) {
  const t = props.draft.teams[props.side];
  return (
    <Card className={cn("gap-3 border-t-4", props.side === "blue" ? "border-t-blue-side" : "border-t-red-side")}>
      <CardHeader>
        <CardTitle className={cn("truncate text-xl", sideText(props.side))}>{props.name}</CardTitle>
        <div className="text-sm text-muted-foreground">
          Draft score <b className="ml-1 text-2xl text-foreground tabular-nums">{props.score.toFixed(1)}</b>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ul className="grid gap-1.5">
          {LANES.map((l) => (
            <li
              key={l}
              className={cn(
                "flex justify-between gap-2 rounded-md border px-2.5 py-2 text-sm",
                t.picks[l] ? "bg-muted/60" : "border-dashed",
              )}
            >
              <span className="text-muted-foreground capitalize">{l}</span>
              <span className="truncate font-medium">{t.picks[l] ? props.idx.name(t.picks[l]!) : "—"}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <span className="mr-1 text-muted-foreground">Bans</span>
          {t.bans.length ? (
            t.bans.map((b) => (
              <Badge key={b} variant="secondary" className="line-through decoration-bad">
                {props.idx.name(b)}
              </Badge>
            ))
          ) : (
            <span className="text-muted-foreground">none yet</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
