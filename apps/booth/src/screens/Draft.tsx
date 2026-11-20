import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Ban, Check, Search, Star, UserRound, X } from "lucide-react";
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
  recommendBans,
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
import { ChampionSplash } from "../components/ChampionSplash";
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
  /** Champion the current human has clicked (hovered) but not locked in yet. */
  const [hovered, setHovered] = useState<ChampId>();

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
    setHovered(undefined);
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

  // Human turn timer: on timeout, lock in the hovered champion, or a sensible random one if none.
  useEffect(() => {
    if (!step || isAiTurn) return;
    if (timeLeft <= 0) {
      act(hovered && !draft.taken.includes(hovered) ? hovered : aiMove(idx, draft, "easy", rng).champ);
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

  const humanTurn = !!step && !isAiTurn;
  const lockIn = () => {
    if (humanTurn && hovered && !draft.taken.includes(hovered)) act(hovered);
  };
  // Enter locks in the hovered champion (unless typing in the search box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !(e.target instanceof HTMLInputElement)) lockIn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const enemyOf = (s: Side): Side => (s === "blue" ? "red" : "blue");
  /** The human whose turn it is (vs Friend: the current drafter; vs AI: you). */
  const actingSide: Side = session.mode === "local" ? (step?.side ?? session.playerSide) : session.playerSide;
  /** A human is banning right now. */
  const banning = step?.type === "ban" && !isAiTurn;
  /**
   * Pro draft: whose team history the cards show. When picking, your own team's;
   * when banning, the opposing team's, so you can see what they're good at.
   */
  const viewSide: Side = banning ? enemyOf(actingSide) : actingSide;
  const viewTeam = session.teamIds?.[viewSide];
  const viewTeamName = viewTeam ? idx.teamName(viewTeam) : undefined;
  const viewingEnemy = banning && !!viewTeam;
  const starColor = viewingEnemy ? sideText(viewSide) : "text-primary";

  /** Ban suggestions: champions that would raise the enemy's score the most if they picked them next. */
  const suggestedBans = useMemo(
    () => (banning ? recommendBans(idx, draft, actingSide, 3) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [banning, draft, actingSide],
  );
  const banThreat = new Map(suggestedBans.map((b) => [b.champ, b.threat]));
  const enemyName = session.nicknames[enemyOf(actingSide)];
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

      <div className="grid gap-3 lg:grid-cols-[minmax(250px,22%)_1fr_minmax(250px,22%)]">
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
          banningIndex={step?.type === "ban" && step.side === "blue" ? draft.teams.blue.bans.length : undefined}
          hover={humanTurn && step?.side === "blue" ? hovered : undefined}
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
                  <Star className={starColor} /> {viewingEnemy ? "Their pool" : "Team pool"}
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
                  <Star className={cn("inline size-3 fill-current", starColor)} /> {viewTeamName}'s record with it
                  {viewingEnemy && " (the team you're banning against)"}
                </span>
              )}
              {banning && (
                <span>
                  <Ban className="inline size-3 text-bad" /> <b className="text-foreground">Best ban</b> would help {enemyName} most
                  next
                </span>
              )}
              <span className="text-muted-foreground/70">Recent {gamesWord}, patch {session.patch} and the 4 before</span>
            </p>
            {banning && suggestedBans.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-bad/40 bg-bad/5 px-3 py-2">
                <span className="text-xs font-semibold text-bad uppercase">Suggested bans</span>
                {suggestedBans.map((b) => (
                  <Button
                    key={b.champ}
                    variant="outline"
                    size="sm"
                    className="h-8 gap-2 border-bad/40 pl-1"
                    onClick={() => {
                      setHovered(b.champ);
                      // Bring its card (where the Confirm button is) into view.
                      document.querySelector(`[data-champ="${b.champ}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
                    }}
                    title={`If ${enemyName} picked ${idx.name(b.champ)} next, their score lead would grow by about ${b.threat.toFixed(1)}`}
                  >
                    <ChampionIcon id={b.champ} name={idx.name(b.champ)} className="size-6" />
                    {idx.name(b.champ)}
                    <span className="text-xs text-bad tabular-nums">+{b.threat.toFixed(1)}</span>
                  </Button>
                ))}
              </div>
            )}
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
                  const threat = banThreat.get(c);
                  return (
                    <div key={c} className="relative" data-champ={c}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                    <button
                      disabled={taken || isAiTurn || !step}
                      onClick={() => setHovered(c)}
                      onDoubleClick={() => act(c)}
                      aria-pressed={hovered === c}
                      className={cn(
                        "relative grid justify-items-center gap-0.5 rounded-lg border bg-background px-1 py-2 text-center transition-colors",
                        "enabled:hover:border-primary enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        "disabled:cursor-default",
                        taken && "opacity-30 grayscale",
                        threat !== undefined && "border-bad/70 bg-bad/5",
                        hovered === c && "border-primary bg-accent ring-2 ring-primary",
                        !taken && (isAiTurn || !step) && "opacity-60",
                      )}
                    >
                      <ChampionIcon id={c} name={idx.name(c)} className="mb-1 size-14" />
                      <div className="text-sm leading-tight font-semibold">{idx.name(c)}</div>
                      <div className="text-[0.7rem] text-muted-foreground">
                        Win {pct(idx.winRate(c))} · Picked {pct(idx.pickRate(c))}
                      </div>
                      <div className="min-h-4 text-[0.7rem]">
                        {threat !== undefined ? (
                          <span className="inline-flex items-center gap-1 rounded bg-bad/15 px-1.5 font-semibold text-bad">
                            <Ban className="size-3" /> Best ban
                          </span>
                        ) : (
                          hint(c)
                        )}
                      </div>
                      {rec && rec.games > 0 && (
                        <span
                          className={cn("absolute top-1 left-1 flex items-center gap-0.5 text-[0.6rem] font-semibold tabular-nums", starColor)}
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
                        {threat !== undefined && (
                          <span>
                            Suggested ban: {enemyName}'s score lead would grow by about {threat.toFixed(1)} if they picked it next
                          </span>
                        )}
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
                    {hovered === c && humanTurn && !taken && (
                      // Confirm sits on the hovered card (a sibling, since the card itself is a button).
                      <Button
                        size="sm"
                        onClick={lockIn}
                        title="Or press Enter. When the timer runs out, this champion is locked in."
                        className={cn(
                          "absolute inset-x-1.5 bottom-1.5 z-10 h-8 font-bold shadow-lg animate-in fade-in zoom-in-95",
                          step?.type === "ban" && "bg-bad text-white hover:bg-bad/85",
                        )}
                      >
                        {step?.type === "ban" ? <Ban data-icon="inline-start" /> : <Check data-icon="inline-start" />}
                        {step?.type === "ban" ? "Confirm ban" : "Confirm pick"}
                      </Button>
                    )}
                    </div>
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
          banningIndex={step?.type === "ban" && step.side === "red" ? draft.teams.red.bans.length : undefined}
          hover={humanTurn && step?.side === "red" ? hovered : undefined}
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
  /** draft: index of the ban slot this team is choosing right now (pulses) */
  banningIndex?: number;
  /** champion hovered (not locked in yet) for the current slot */
  hover?: ChampId;
  /** trading phase: this team's slots can be clicked to swap */
  tradable?: boolean;
  selected?: Lane;
  onSlot?: (l: Lane) => void;
}) {
  const t = props.draft.teams[props.side];
  const blue = props.side === "blue";
  // Five banners: in pick order during the draft, by lane once trading starts.
  const slots = props.showLanes
    ? LANES.map((lane) => ({ key: lane, lane, champ: t.picks[lane] }))
    : [0, 1, 2, 3, 4].map((i) => ({ key: String(i), lane: undefined, champ: t.order[i], picking: props.pickingIndex === i }));

  return (
    <Card className={cn("gap-3 overflow-hidden py-4 transition-shadow", props.tradable && "ring-1 ring-primary/50")}>
      <CardHeader className="relative px-4">
        {/* slanted side colour tab */}
        <span
          aria-hidden
          className={cn("absolute top-0 right-3 h-5 w-14 -skew-x-[25deg] rounded-sm", blue ? "bg-blue-side" : "bg-red-side")}
        />
        <CardTitle className={cn("flex min-w-0 items-center gap-2 pr-16 text-xl", sideText(props.side))}>
          {props.team && <TeamLogo id={props.team.id} name={props.team.name} className="size-7" />}
          <span className="truncate">{props.name}</span>
        </CardTitle>
        <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{props.subtitle ?? (blue ? "Blue side" : "Red side")}</span>
          <span className="shrink-0">
            Draft score <b className="ml-1 text-xl text-foreground tabular-nums">{props.score.toFixed(1)}</b>
          </span>
        </div>
      </CardHeader>

      <CardContent className="grid gap-2 px-3">
        <ul className="grid gap-2">
          {slots.map((slot) => {
            const picking = "picking" in slot && slot.picking;
            // A hovered (not yet locked) champion previews in the pulsing slot.
            const preview = picking && props.hover ? props.hover : undefined;
            const c = slot.champ ?? preview;
            const lane = slot.lane;
            const offRole = !!c && !!lane && props.idx.roleGames(c, lane) < OFF_ROLE_GAMES;
            const selected = !!lane && props.selected === lane;
            const clickable = props.tradable && !!c && !!lane;
            const banner = cn(
              "relative block h-[clamp(64px,11vh,112px)] w-full overflow-hidden rounded-lg border text-left",
              c ? "border-border" : "border-border/60 bg-muted/30",
              picking && (blue ? "animate-pulse border-2 border-blue-side" : "animate-pulse border-2 border-red-side"),
              clickable && "transition hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              selected && "border-2 border-primary ring-2 ring-primary",
              props.selected && clickable && !selected && "border-primary/50",
            );
            const inner = (
              <>
                {c ? (
                  <>
                    <ChampionSplash id={c} name={props.idx.name(c)} className={preview ? "opacity-70" : undefined} />
                    {/* side-tinted fade so overlays stay readable */}
                    <span
                      aria-hidden
                      className={cn(
                        "absolute inset-0 bg-linear-to-r to-transparent to-60%",
                        blue ? "from-blue-side/35" : "from-red-side/35",
                      )}
                    />
                    <span className="sr-only">{props.idx.name(c)}</span>
                  </>
                ) : (
                  <UserRound aria-hidden className="absolute top-1/2 left-6 size-12 -translate-y-1/2 text-muted-foreground/15" />
                )}
                {lane && (
                  <span className="absolute top-1.5 left-1.5 grid size-8 place-items-center rounded-md bg-black/70 backdrop-blur-sm">
                    <LaneIcon lane={lane} className="size-5" />
                  </span>
                )}
                {offRole && (
                  <span
                    className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[0.6rem] font-semibold text-bad uppercase"
                    title="Few games in this lane: −4 points"
                  >
                    off-role
                  </span>
                )}
                {picking && (
                  <span
                    className={cn(
                      "absolute top-1/2 right-3 -translate-y-1/2 text-sm font-semibold",
                      preview && "rounded bg-black/70 px-2 py-0.5",
                      sideText(props.side),
                    )}
                  >
                    Selecting…
                  </span>
                )}
              </>
            );
            return (
              <li key={slot.key} title={c ? props.idx.name(c) : undefined}>
                {clickable ? (
                  <button onClick={() => props.onSlot?.(lane!)} aria-pressed={selected} className={banner}>
                    {inner}
                  </button>
                ) : (
                  <div className={banner}>{inner}</div>
                )}
              </li>
            );
          })}
        </ul>

        {/* bans: five slots */}
        <div className="mt-1 grid grid-cols-5 gap-1.5" aria-label="Bans">
          {[0, 1, 2, 3, 4].map((i) => {
            const b = t.bans[i];
            const banning = props.banningIndex === i;
            const preview = banning && props.hover ? props.hover : undefined;
            return (
              <div
                key={i}
                title={b ? `Banned: ${props.idx.name(b)}` : preview ? `Banning: ${props.idx.name(preview)}` : "Ban"}
                className={cn(
                  "relative grid aspect-square place-items-center overflow-hidden rounded-md border border-border/60 bg-muted/30",
                  banning && "animate-pulse border-2 border-bad",
                )}
              >
                {preview ? (
                  <ChampionIcon id={preview} name={props.idx.name(preview)} className="size-full rounded-none ring-0" />
                ) : b ? (
                  <>
                    <ChampionIcon id={b} name={props.idx.name(b)} className="size-full rounded-none opacity-60 ring-0 grayscale" />
                    <span className="pointer-events-none absolute inset-0 grid place-items-center">
                      <span className="h-0.5 w-[130%] -rotate-45 bg-bad" />
                    </span>
                  </>
                ) : (
                  <Ban aria-hidden className="size-4 text-muted-foreground/30" />
                )}
              </div>
            );
          })}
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
