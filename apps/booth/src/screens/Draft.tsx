import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Check, Search, Star, X } from "lucide-react";
import {
  DRAFT_ORDER,
  LANES,
  TRADE_LOCK_SECONDS,
  TRADE_PHASE_SECONDS,
  aiMove,
  aiTrade,
  createRng,
  currentStep,
  isDraftDone,
  newDraft,
  openLanes,
  pickChampion,
  scoreDraft,
  swapLanes,
  tradesOpen,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  type StatsIndex,
  type TradeMove,
} from "@draft-vs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { LaneIcon } from "../components/LaneIcon";
import { TeamLogo } from "../components/TeamLogo";
import type { Session } from "../App";

const TURN_SECONDS = 30;
const AI_DELAY_MS = 900;
const OFF_ROLE_GAMES = 10;

/** Trading phase state (after all ten champions are locked in). */
interface Trade {
  secondsLeft: number;
  selected?: { side: Side; lane: Lane };
  ready: Record<Side, boolean>;
  /** draft scores when trading started, to show what the trades gained */
  startScores: Record<Side, number>;
  aiMoves: TradeMove[];
  /** the AI has made its trades (or decided not to) */
  aiDone: boolean;
}
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
export const sideText = (s: Side) => (s === "blue" ? "text-blue-side" : "text-red-side");

export function Draft(props: { session: Session; idx: StatsIndex; onDone: (d: DraftState) => void; onQuit: () => void }) {
  const { session, idx } = props;
  const rng = useMemo(() => createRng(session.seed), [session.seed]);
  const [draft, setDraft] = useState(() => newDraft(session.patch, session.playerSide, session.teamIds));
  const [query, setQuery] = useState("");
  /** "pro games" or "solo queue games", for labels */
  const gamesWord = session.source === "soloq" ? "solo queue games" : "pro games";
  /** Champion list filter by usual role (most-played lane in this data). Kept across turns. */
  const [role, setRole] = useState<Lane | "all">("all");
  /** Pro draft: only show champions the viewing team has played */
  const [teamPool, setTeamPool] = useState(false);
  const [timeLeft, setTimeLeft] = useState(TURN_SECONDS);

  const [trade, setTrade] = useState<Trade>();

  const step = currentStep(draft);
  const isAiTurn = !!step && session.mode !== "local" && step.side !== session.playerSide;
  const pool = useMemo(() => idx.pool(), [idx]);
  const live = scoreDraft(idx, draft);
  const humans: Side[] = session.mode === "local" ? ["blue", "red"] : [session.playerSide];
  const aiSide: Side | undefined = session.mode === "local" ? undefined : session.playerSide === "blue" ? "red" : "blue";
  const canTrade = !!trade && tradesOpen(trade.secondsLeft);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const finished = useRef(false);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    props.onDone(latestDraft.current);
  };

  /** Bans and picks. Picks have no lane until the trading phase (lanes are fitted behind the scenes for scoring). */
  const act = (champ: ChampId) => {
    if (!step) return;
    const next = pickChampion(idx, draft, champ);
    setDraft(next);
    setQuery("");
    setTimeLeft(TURN_SECONDS);
    if (isDraftDone(next)) {
      const sc = scoreDraft(idx, next);
      setTrade({
        secondsLeft: TRADE_PHASE_SECONDS,
        // The AI side counts as ready; it trades on its own.
        ready: { blue: aiSide === "blue", red: aiSide === "red" },
        startScores: { blue: sc.blue.total, red: sc.red.total },
        aiMoves: [],
        aiDone: aiSide === undefined,
      });
    }
  };

  // AI turn
  useEffect(() => {
    if (!isAiTurn || session.mode === "local") return;
    const t = setTimeout(() => {
      const m = aiMove(idx, draft, session.mode as "easy" | "normal" | "hard", rng);
      act(m.champ);
    }, AI_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, isAiTurn]);

  // Human turn timer: on timeout, auto-pick a sensible champion.
  useEffect(() => {
    if (!step || isAiTurn) return;
    if (timeLeft <= 0) {
      const m = aiMove(idx, draft, "easy", rng);
      act(m.champ);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, step, isAiTurn]);

  // Trading: the AI makes its swaps shortly after the phase starts.
  const tradeStarted = !!trade;
  useEffect(() => {
    if (!tradeStarted || !aiSide) return;
    const t = setTimeout(() => {
      const r = aiTrade(idx, latestDraft.current, aiSide, session.mode as "easy" | "normal" | "hard");
      if (r.moves.length) setDraft(r.draft);
      setTrade((tr) => tr && { ...tr, aiMoves: r.moves, aiDone: true });
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeStarted]);

  // Trading clock: 60s total, trades close at 20s left, the game starts at 0.
  useEffect(() => {
    if (!trade) return;
    if (trade.secondsLeft <= 0) return finish();
    const t = setTimeout(() => setTrade((tr) => tr && { ...tr, secondsLeft: tr.secondsLeft - 1 }), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade?.secondsLeft]);

  // Everyone ready → start the game.
  const allReady = !!trade && humans.every((h) => trade.ready[h]);
  useEffect(() => {
    if (!allReady) return;
    const t = setTimeout(finish, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allReady]);

  /** Click one of your champions, then another, to swap their lanes. */
  const onSlot = (side: Side, l: Lane) => {
    if (!trade || !canTrade || !humans.includes(side) || trade.ready[side]) return;
    const sel = trade.selected;
    if (!sel || sel.side !== side) return setTrade({ ...trade, selected: { side, lane: l } });
    if (sel.lane !== l) setDraft((d) => swapLanes(d, side, sel.lane, l));
    setTrade({ ...trade, selected: undefined });
  };

  /** "Cloud9 Kia" under a human's name; "AI · normal" under an AI team. */
  const teamFor = (s: Side) => {
    const id = session.teamIds?.[s];
    return id ? { id, name: idx.teamName(id) } : undefined;
  };
  const subtitleFor = (s: Side) => {
    const team = session.teamIds?.[s];
    const isAi = session.mode !== "local" && s !== session.playerSide;
    if (isAi) return team ? `AI · ${session.mode}` : undefined;
    return team ? idx.teamName(team) : undefined;
  };

  /** Pro draft: whose team history the cards show (yours vs AI; the picking player's in vs Friend). */
  const viewSide: Side = session.mode === "local" ? (step?.side ?? session.playerSide) : session.playerSide;
  const viewTeam = session.teamIds?.[viewSide];
  const viewTeamName = viewTeam ? idx.teamName(viewTeam) : undefined;

  const enemyOf = (s: Side): Side => (s === "blue" ? "red" : "blue");
  const visible = pool.filter(
    (c) =>
      idx.name(c).toLowerCase().includes(query.toLowerCase()) &&
      (role === "all" || idx.mainRole(c)?.lane === role) &&
      (!teamPool || !viewTeam || idx.teamRecord(viewTeam, c).games > 0),
  );
  const open = step ? openLanes(draft, step.side) : [];
  const enemyPicks = step ? draft.teams[enemyOf(step.side)].picks : {};

  /** Hint for the current picker: matchup vs an enemy already picked for this champion's usual role. */
  const hint = (c: ChampId) => {
    if (!step || step.type !== "pick") return null;
    const l = idx.bestLane(c, open);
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
        <div className="flex gap-2">
          <Badge variant="outline" className="h-7 px-3 text-sm">
            {session.source === "soloq" ? "Solo queue" : "Pro"}
          </Badge>
          <Badge variant="outline" className="h-7 px-3 text-sm">
            Patch {session.patch}
          </Badge>
        </div>

        <div
          className={cn(
            "min-w-[min(420px,100%)] rounded-lg border bg-card px-4 py-2",
            step?.side === "blue" && "border-blue-side/60",
            step?.side === "red" && "border-red-side/60",
            trade && "border-primary/70 animate-in fade-in slide-in-from-top-2 duration-500",
          )}
          aria-live="polite"
        >
          {trade ? (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-4 text-lg">
                <span className="flex items-center gap-2">
                  <ArrowLeftRight className="size-4 text-primary" />
                  <span className="font-semibold">Trading phase</span>
                  <span className="text-sm text-muted-foreground">
                    {canTrade ? `trades close in ${trade.secondsLeft - TRADE_LOCK_SECONDS}s` : "trades locked · runes & spells"}
                  </span>
                </span>
                <span className={cn("font-bold tabular-nums", canTrade ? "text-primary" : "text-muted-foreground")}>
                  {trade.secondsLeft}s
                </span>
              </div>
              <Progress value={(trade.secondsLeft / TRADE_PHASE_SECONDS) * 100} className="h-1" />
            </div>
          ) : step ? (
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
        <TeamPanel
          side="blue"
          draft={draft}
          idx={idx}
          name={session.nicknames.blue}
          subtitle={subtitleFor("blue")}
          team={teamFor("blue")}
          score={live.blue.total}
          showLanes={!!trade}
          pickingIndex={step?.type === "pick" && step.side === "blue" ? draft.teams.blue.order.length : undefined}
          tradable={canTrade && humans.includes("blue") && !trade?.ready.blue}
          selected={trade?.selected?.side === "blue" ? trade.selected.lane : undefined}
          onSlot={(l) => onSlot("blue", l)}
        />

        {trade ? (
          <TradingCard
            trade={trade}
            canTrade={canTrade}
            humans={humans}
            aiSide={aiSide}
            names={session.nicknames}
            scores={{ blue: live.blue.total, red: live.red.total }}
            idx={idx}
            onReady={(side) => setTrade({ ...trade, ready: { ...trade.ready, [side]: true }, selected: undefined })}
            onStart={finish}
          />
        ) : (
        <Card className="gap-3 py-3">
          <CardContent className="grid gap-3 px-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="h-10 pl-9"
                  placeholder="Search champion…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  disabled={isAiTurn || !step}
                />
              </div>
              {viewTeam && (
                <Toggle
                  variant="outline"
                  pressed={teamPool}
                  onPressedChange={setTeamPool}
                  title={`Only champions ${viewTeamName} has played`}
                  className="h-10 px-3 data-[state=on]:border-primary data-[state=on]:bg-accent"
                >
                  <Star className="text-primary" /> Team pool
                </Toggle>
              )}
              <ToggleGroup
                type="single"
                variant="outline"
                value={role}
                onValueChange={(v) => v && setRole(v as Lane | "all")}
                aria-label="Filter by usual role"
                spacing={1}
              >
                <ToggleGroupItem value="all" className="h-10 px-3 data-[state=on]:border-primary data-[state=on]:bg-accent">
                  All
                </ToggleGroupItem>
                {LANES.map((l) => (
                  // Plain title: wrapping in a Tooltip trigger would overwrite the toggle's data-state.
                  <ToggleGroupItem
                    key={l}
                    value={l}
                    aria-label={l}
                    title={`Champions usually played ${l === "bot" ? "bot lane" : l}`}
                    className="h-10 px-2 data-[state=on]:border-primary data-[state=on]:bg-accent"
                  >
                    <LaneIcon lane={l} className="size-5" />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                <b className="text-foreground">Win</b> how often teams with this champion won
              </span>
              <span>
                <b className="text-foreground">Picked</b> share of {gamesWord} it was picked in
              </span>
              <span>
                <span className="text-good">▲</span>/<span className="text-bad">▼</span> good / bad matchup vs the enemy in its usual role
              </span>
              {viewTeam && (
                <span>
                  <Star className="inline size-3 fill-current text-primary" /> {viewTeamName}'s record with it
                </span>
              )}
              <span className="text-muted-foreground/70">Recent {gamesWord}, patch {session.patch} and the 4 before</span>
            </p>
            <ScrollArea className="h-[66vh] pr-3">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
                {visible.length === 0 && (
                  <p className="col-span-full py-8 text-center text-sm text-muted-foreground">No champions match these filters.</p>
                )}
                {visible.map((c) => {
                  const taken = draft.taken.includes(c);
                  const games = idx.games(c);
                  const lowData = games < 10;
                  const rec = viewTeam ? idx.teamRecord(viewTeam, c) : undefined;
                  return (
                    <Tooltip key={c}>
                      <TooltipTrigger asChild>
                    <button
                      disabled={taken || isAiTurn || !step}
                      onClick={() => act(c)}
                      className={cn(
                        "relative grid justify-items-center gap-0.5 rounded-lg border bg-background px-1 py-2 text-center transition-colors",
                        "enabled:hover:border-primary enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        "disabled:cursor-default",
                        taken && "opacity-30 grayscale",
                        !taken && (isAiTurn || !step) && "opacity-60",
                      )}
                    >
                      <ChampionIcon id={c} name={idx.name(c)} className="mb-1 size-14" />
                      <div className="text-sm leading-tight font-semibold">{idx.name(c)}</div>
                      <div className="text-[0.7rem] text-muted-foreground">
                        Win {pct(idx.winRate(c))} · Picked {pct(idx.pickRate(c))}
                      </div>
                      <div className="min-h-4 text-[0.7rem]">{hint(c)}</div>
                      {rec && rec.games > 0 && (
                        <span
                          className="absolute top-1 left-1 flex items-center gap-0.5 text-[0.6rem] font-semibold text-primary tabular-nums"
                          aria-label={`${viewTeamName} record ${rec.wins}-${rec.games - rec.wins}`}
                        >
                          <Star className="size-2.5 fill-current" />
                          {rec.wins}–{rec.games - rec.wins}
                        </span>
                      )}
                      {lowData && (
                        <Badge variant="outline" className="absolute top-1 right-1 h-4 px-1 text-[0.55rem] text-muted-foreground">
                          low data
                        </Badge>
                      )}
                    </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="grid gap-0.5 text-left">
                        <b>{idx.name(c)}</b>
                        <span>~{Math.max(1, Math.round(games))} recent {gamesWord}</span>
                        {rec && (rec.games > 0 || rec.vsGames > 0) && (
                          <span>
                            {viewTeamName}: {rec.games ? `${rec.wins}–${rec.games - rec.wins} with it` : "never played it"}
                            {rec.vsGames ? ` · ${rec.vsWins}–${rec.vsGames - rec.vsWins} against it` : ""}
                          </span>
                        )}
                        {(() => {
                          const m = idx.mainRole(c);
                          return m ? (
                            <span>
                              Usually {m.lane} ({Math.round(m.share * 100)}% of its {gamesWord})
                            </span>
                          ) : null;
                        })()}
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
        )}

        <TeamPanel
          side="red"
          draft={draft}
          idx={idx}
          name={session.nicknames.red}
          subtitle={subtitleFor("red")}
          team={teamFor("red")}
          score={live.red.total}
          showLanes={!!trade}
          pickingIndex={step?.type === "pick" && step.side === "red" ? draft.teams.red.order.length : undefined}
          tradable={canTrade && humans.includes("red") && !trade?.ready.red}
          selected={trade?.selected?.side === "red" ? trade.selected.lane : undefined}
          onSlot={(l) => onSlot("red", l)}
        />
      </div>
    </div>
  );
}

function TeamPanel(props: {
  side: Side;
  draft: DraftState;
  idx: StatsIndex;
  name: string;
  score: number;
  /** team name / AI level line under the player name */
  subtitle?: string;
  /** Pro draft: the team this side plays as (logo next to the name) */
  team?: { id: string; name: string };
  /** trading phase (and after): show lanes. During the draft only the pick order is shown. */
  showLanes: boolean;
  /** draft: index of the pick slot this team is choosing right now (pulses) */
  pickingIndex?: number;
  /** trading phase: this team's slots can be clicked to swap */
  tradable?: boolean;
  selected?: Lane;
  onSlot?: (l: Lane) => void;
}) {
  const t = props.draft.teams[props.side];
  return (
    <Card
      className={cn(
        "gap-3 border-t-4 transition-shadow",
        props.side === "blue" ? "border-t-blue-side" : "border-t-red-side",
        props.tradable && "ring-1 ring-primary/50",
      )}
    >
      <CardHeader>
        <CardTitle className={cn("flex min-w-0 items-center gap-2 text-xl", sideText(props.side))}>
          {props.team && <TeamLogo id={props.team.id} name={props.team.name} className="size-7" />}
          <span className="truncate">{props.name}</span>
        </CardTitle>
        {props.subtitle && <div className="-mt-1 truncate text-xs text-muted-foreground">{props.subtitle}</div>}
        <div className="text-sm text-muted-foreground">
          Draft score <b className="ml-1 text-2xl text-foreground tabular-nums">{props.score.toFixed(1)}</b>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!props.showLanes ? (
          <ul className="grid gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => {
              const c = t.order[i];
              const picking = props.pickingIndex === i;
              return (
                <li
                  key={i}
                  className={cn(
                    "flex min-h-12 items-center gap-2 rounded-md border px-2 py-1.5 text-sm",
                    c ? "bg-muted/60" : "border-dashed",
                    picking && "animate-pulse border-solid border-primary bg-accent",
                  )}
                >
                  {c ? (
                    <>
                      <ChampionIcon id={c} name={props.idx.name(c)} className="size-9" />
                      <span className="truncate font-medium">{props.idx.name(c)}</span>
                    </>
                  ) : (
                    <span className={cn("text-xs", picking ? "font-semibold text-primary" : "text-muted-foreground/60")}>
                      {picking ? "Picking…" : ""}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
        <ul className="grid gap-1.5">
          {LANES.map((l) => {
            const c = t.picks[l];
            const offRole = !!c && props.idx.roleGames(c, l) < OFF_ROLE_GAMES;
            const selected = props.selected === l;
            const content = (
              <>
                <LaneIcon lane={l} />
                {c ? (
                  <>
                    <ChampionIcon id={c} name={props.idx.name(c)} className="size-9" />
                    <span className="min-w-0 flex-1 truncate text-left font-medium">{props.idx.name(c)}</span>
                    {offRole && (
                      <span className="shrink-0 text-[0.6rem] font-semibold text-bad uppercase" title="Few games in this lane: −4 points">
                        off-role
                      </span>
                    )}
                  </>
                ) : (
                  <span className="ml-auto text-muted-foreground">—</span>
                )}
              </>
            );
            const base = cn(
              "flex min-h-12 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-sm",
              c ? "bg-muted/60" : "border-dashed",
            );
            return (
              <li key={l}>
                {props.tradable && c ? (
                  <button
                    onClick={() => props.onSlot?.(l)}
                    aria-pressed={selected}
                    className={cn(
                      base,
                      "transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      selected && "border-primary bg-accent ring-2 ring-primary",
                      props.selected && !selected && "border-primary/40",
                    )}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={base}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
        )}
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <span className="mr-1 text-muted-foreground">Bans</span>
          {t.bans.length ? (
            t.bans.map((b) => (
              <div key={b} className="relative" title={`Banned: ${props.idx.name(b)}`}>
                <ChampionIcon id={b} name={props.idx.name(b)} className="size-8 opacity-60 grayscale" />
                {/* red slash = banned */}
                <span className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="h-0.5 w-10 -rotate-45 rounded bg-bad" />
                </span>
              </div>
            ))
          ) : (
            <span className="text-muted-foreground">none yet</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Centre panel during the trading phase: the rule, how to swap, score changes, Ready buttons. */
function TradingCard(props: {
  trade: Trade;
  canTrade: boolean;
  humans: Side[];
  aiSide?: Side;
  names: Record<Side, string>;
  scores: Record<Side, number>;
  idx: StatsIndex;
  onReady: (side: Side) => void;
  onStart: () => void;
}) {
  const { trade, canTrade } = props;
  return (
    <Card className="animate-in fade-in duration-500">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <ArrowLeftRight className="size-5 text-primary" /> Trading phase
          <Badge variant="outline">Flex swaps</Badge>
        </CardTitle>
        <p className="text-sm leading-relaxed text-muted-foreground">
          All ten champions are locked in, so lanes are revealed: each champion starts in its usual role. Like pro teams, you
          can now trade champions between your own players. Trades close when {TRADE_LOCK_SECONDS} seconds remain, so
          everyone can set runes and Summoner Spells.
        </p>
      </CardHeader>
      <CardContent className="grid gap-4">
        {canTrade ? (
          <div className="rounded-lg border border-primary/40 bg-accent/40 px-3 py-2 text-sm">
            <b>Click one of your champions, then another, to swap their lanes.</b>{" "}
            <span className="text-muted-foreground">Fix any off-role picks and play the lane matchups. Your score updates live.</span>
          </div>
        ) : (
          <div className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
            Trades are locked. Setting runes and Summoner Spells…
          </div>
        )}

        <ul className="grid gap-2">
          {props.humans.map((side) => {
            const delta = props.scores[side] - trade.startScores[side];
            return (
              <li key={side} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2">
                <span>
                  <b className={sideText(side)}>{props.names[side]}</b>
                  <span className="ml-3 text-muted-foreground tabular-nums">
                    {trade.startScores[side].toFixed(1)} → <b className="text-foreground">{props.scores[side].toFixed(1)}</b>
                  </span>
                  {Math.abs(delta) >= 0.05 && (
                    <span className={cn("ml-2 font-semibold tabular-nums", delta > 0 ? "text-good" : "text-bad")}>
                      {delta > 0 ? "+" : ""}
                      {delta.toFixed(1)}
                    </span>
                  )}
                </span>
                {trade.ready[side] ? (
                  <Badge className="h-8 px-3">
                    <Check /> Ready
                  </Badge>
                ) : (
                  <Button onClick={() => props.onReady(side)} disabled={!canTrade}>
                    <Check data-icon="inline-start" /> Lock in{props.humans.length > 1 ? ` (${props.names[side]})` : ""}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>

        {props.aiSide && (
          <p className="text-sm text-muted-foreground">
            <b className={sideText(props.aiSide)}>{props.names[props.aiSide]}</b>{" "}
            {!trade.aiDone
              ? "is looking at trades…"
              : trade.aiMoves.length
                ? `traded: ${trade.aiMoves.map((m) => `${props.idx.name(m.champ)} → ${m.to}`).join(", ")}`
                : "kept its lanes."}
          </p>
        )}

        {!canTrade && (
          <Button size="lg" className="h-11 justify-self-center px-6 font-bold" onClick={props.onStart}>
            Start the game
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
