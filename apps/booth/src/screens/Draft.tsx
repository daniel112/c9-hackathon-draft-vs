import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Ban, Check, ChevronLeft, ChevronRight, Info, Search, Star, UserRound, X } from "lucide-react";
import {
  DEFAULT_WEIGHTS as W,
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
  planAiTurn,
  recommendBans,
  answersTo,
  bestPartners,
  comfortPicks,
  mostBanned,
  strongestNow,
  strugglesAgainst,
  scoreDraft,
  swapLanes,
  tradesOpen,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  type StatsIndex,
  type ScoreBreakdown,
  type ScoutRow,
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
import { MatchupIntro } from "../components/MatchupIntro";
import type { Session } from "../App";

/** Real pro draft time per ban or pick (Hard and vs Friend). */
const REAL_TURN_SECONDS = 30;
/** Normal: a little longer than the real clock. */
const NORMAL_TURN_SECONDS = 45;
/** At or below this many seconds the timer turns red and the countdown appears. */
const LOW_TIME = 10;
/** At or below this, the screen edges glow and the slot says what will be locked in. */
const CRITICAL_TIME = 5;

/**
 * What the player gets to see. The AI drafts at full strength on every level; difficulty only
 * changes how much help you get.
 */
interface Assist {
  /** untimed scouting report before the draft (Pro draft only) */
  scoutingPeriod: boolean;
  /** suggested bans and "Best ban" tags */
  suggestions: boolean;
  /** draft scores and live score bars during the draft (always shown on the result screen) */
  liveScore: boolean;
  /** scouting panels beside the champion list */
  scoutPanels: boolean;
  /** counter-pick info: matchup arrows on cards, "Answers to their picks", "Struggles against", ban targets */
  counters: boolean;
  /** seconds per ban or pick; null = no clock on human turns (no countdown, never auto-locks) */
  turnSeconds: number | null;
}
export const ASSIST: Record<Session["mode"], Assist> = {
  easy: { scoutingPeriod: true, suggestions: true, liveScore: true, scoutPanels: true, counters: true, turnSeconds: null },
  normal: { scoutingPeriod: true, suggestions: false, liveScore: true, scoutPanels: true, counters: true, turnSeconds: NORMAL_TURN_SECONDS },
  // Hard still gets the pre-draft report, so you know who you're facing; nothing after that.
  hard: { scoutingPeriod: true, suggestions: false, liveScore: false, scoutPanels: false, counters: false, turnSeconds: REAL_TURN_SECONDS },
  local: { scoutingPeriod: false, suggestions: true, liveScore: true, scoutPanels: true, counters: true, turnSeconds: REAL_TURN_SECONDS },
};
/** vs Friend with draft helpers off: synergy picks and the live score only. */
const LOCAL_NO_HELPERS: Assist = { ...ASSIST.local, suggestions: false, counters: false };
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
  const assist = session.mode === "local" && session.helpers === false ? LOCAL_NO_HELPERS : ASSIST[session.mode];
  /** Seconds per turn; null on Easy (untimed: no countdown, no auto lock-in). */
  const turnSeconds = assist.turnSeconds;
  const timed = turnSeconds !== null;
  /** The clock a turn starts on. Untimed games keep the real clock only to pace the AI. */
  const clock = turnSeconds ?? REAL_TURN_SECONDS;
  const [timeLeft, setTimeLeft] = useState(clock);
  /** Champion the current human has clicked (hovered) but not locked in yet. */
  const [hovered, setHovered] = useState<ChampId>();
  /** What the AI is hovering on its turn (shown in its ban slot / pick banner like a human hover). */
  const [aiHover, setAiHover] = useState<ChampId>();

  const [trade, setTrade] = useState<Trade>();
  /**
   * Easy + Pro draft only: a scouting period before the draft, with no clock, so new players can
   * read both teams' reports. START DRAFT (or Enter) ends it.
   */
  const [scouting, setScouting] = useState(assist.scoutingPeriod && session.source === "pro" && !!session.teamIds);
  /** Pro draft vs AI: a full-screen "your team VS ???" cinematic first; the opponent roulette lands on the real one. */
  const [intro, setIntro] = useState(session.source === "pro" && session.mode !== "local" && !!session.teamIds);
  /** Nothing moves (no clock, no AI) during the intro or the scouting period. */
  const paused = intro || scouting;
  const startDraft = () => {
    setScouting(false);
    setTimeLeft(clock);
  };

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
    setAiHover(undefined);
    setQuery("");
    setTimeLeft(clock);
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

  /**
   * AI turn, played at human speed: it thinks (4 s up to 1 s before its clock runs out, leaning long
   * on Easy and short on Hard), hovers, sometimes changes its mind, then locks in. The choice is
   * full strength on every difficulty. Each turn has its own RNG from the seed and step, so a
   * replay (or a StrictMode re-render) plans the same turn.
   */
  const aiPlan = useMemo(
    () =>
      paused || !isAiTurn || session.mode === "local"
        ? undefined
        : planAiTurn(idx, draft, {
            strength: "hard",
            pace: session.mode,
            turnSeconds: clock,
            rng: createRng((session.seed ^ Math.imul(draft.step + 1, 0x9e3779b1)) >>> 0),
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, isAiTurn, paused],
  );
  useEffect(() => {
    if (!aiPlan) return;
    const ts = aiPlan.hovers.map((h) => setTimeout(() => setAiHover(h.champ), h.atMs));
    ts.push(setTimeout(() => act(aiPlan.champ), aiPlan.lockAtMs));
    return () => ts.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiPlan]);

  // Turn clock (both sides). On a human timeout, lock in the hovered champion, or a sensible random
  // one if none. The AI always locks in before its clock runs out. Untimed (Easy): no clock at all.
  useEffect(() => {
    if (paused || !step || !timed) return;
    if (timeLeft <= 0) {
      if (!isAiTurn) act(hovered && !draft.taken.includes(hovered) ? hovered : aiMove(idx, draft, "easy", rng).champ);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, step, isAiTurn, paused]);

  // Trading: the AI makes its swaps shortly after the phase starts.
  const tradeStarted = !!trade;
  useEffect(() => {
    if (!tradeStarted || !aiSide) return;
    const t = setTimeout(() => {
      const r = aiTrade(idx, latestDraft.current, aiSide, "hard");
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

  const humanTurn = !!step && !isAiTurn && !paused;
  /** The hover shown in the ban slot / pick banner: yours on your turn, the AI's on its turn. */
  const shownHover = humanTurn ? hovered : isAiTurn && !paused ? aiHover : undefined;
  const lockIn = () => {
    if (humanTurn && hovered && !draft.taken.includes(hovered)) act(hovered);
  };
  // Enter locks in the hovered champion (unless typing in the search box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.target instanceof HTMLInputElement) return;
      if (intro) return; // the intro handles its own keys
      if (scouting) startDraft();
      else lockIn();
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
    () => (banning && assist.suggestions ? recommendBans(idx, draft, actingSide, 3) : []),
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
    if (!assist.counters || !step || step.type !== "pick") return null;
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

  const stepIdx = draft.step;
  const phaseLabel = scouting
    ? "Scouting"
    : trade
    ? "Trading"
    : !step
      ? "Draft complete"
      : stepIdx < 6
        ? "Ban phase 1"
        : stepIdx < 12
          ? "Pick phase 1"
          : stepIdx < 16
            ? "Ban phase 2"
            : "Pick phase 2";
  const panelProps = {
    draft,
    idx,
    live,
    trade: !!trade,
    step,
    viewer: actingSide,
    counters: assist.counters,
    teamIds: session.teamIds,
    names: session.nicknames,
    onChampion: (c: ChampId) => humanTurn && !draft.taken.includes(c) && setHovered(c),
  };

  const aiSideTeam = aiSide ? session.teamIds?.[aiSide] : undefined;
  const myTeam = session.teamIds?.[session.playerSide];

  const urgent = timed && humanTurn && !intro && !scouting && timeLeft <= CRITICAL_TIME && timeLeft > 0;

  return (
    <div className="grid gap-3">
      {urgent && (
        // Red glow around the screen edges on your own turn, stronger as time runs out.
        <div
          key={timeLeft}
          aria-hidden
          className="pointer-events-none fixed inset-0 z-40 animate-edge-beat motion-reduce:animate-none"
          style={{ boxShadow: `inset 0 0 ${60 + (CRITICAL_TIME - timeLeft) * 25}px ${8 + (CRITICAL_TIME - timeLeft) * 6}px color-mix(in oklab, var(--bad) ${40 + (CRITICAL_TIME - timeLeft) * 10}%, transparent)` }}
        />
      )}
      {intro && myTeam && aiSideTeam && (
        <MatchupIntro
          idx={idx}
          mine={myTeam}
          opponent={aiSideTeam}
          mySide={session.playerSide}
          playerName={session.nicknames[session.playerSide]}
          seed={session.seed}
          onDone={() => {
            setIntro(false);
            setTimeLeft(clock);
          }}
        />
      )}
      <TopBars
        idx={idx}
        names={session.nicknames}
        subtitles={{ blue: subtitleFor("blue"), red: subtitleFor("red") }}
        teams={{ blue: teamFor("blue"), red: teamFor("red") }}
        center={
          <div className="grid justify-items-center gap-1 text-xs text-muted-foreground">
            <span>
              {session.source === "soloq" ? "Solo queue" : "Pro"} · Patch {session.patch}
            </span>
            <Button variant="ghost" size="sm" className="h-7" onClick={props.onQuit}>
              <X data-icon="inline-start" /> Quit
            </Button>
          </div>
        }
      />

      <div className={cn("grid gap-3", assist.scoutPanels && "xl:grid-cols-[260px_minmax(0,1fr)_260px]")}>
        {assist.scoutPanels && <ScoutPanel side="blue" {...panelProps} hidden={scouting} />}

        {scouting ? (
          <ScoutingReport
            idx={idx}
            draft={draft}
            teamIds={session.teamIds!}
            names={session.nicknames}
            viewer={actingSide}
            turnSeconds={turnSeconds}
            onStart={startDraft}
          />
        ) : trade ? (
          <TradingCard
            trade={trade}
            canTrade={canTrade}
            humans={humans}
            aiSide={aiSide}
            names={session.nicknames}
            scores={{ blue: live.blue.total, red: live.red.total }}
            showScores={assist.liveScore}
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
              <Tooltip>
                <TooltipTrigger asChild>
                  <span role="img" aria-label="Legend" tabIndex={0} className="grid size-10 place-items-center rounded-md border text-muted-foreground hover:text-foreground">
                    <Info className="size-4" />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-80">
                <div className="grid gap-1 text-left">
              <span>
                <b className="text-foreground">Win</b> how often teams with this champion won
              </span>
              <span>
                <b className="text-foreground">Picked</b> share of {gamesWord} it was picked in
              </span>
              {assist.counters && (
                <span>
                  <span className="text-good">▲</span>/<span className="text-bad">▼</span> good / bad matchup vs the enemy in its usual role
                </span>
              )}
              {viewTeam && (
                <span>
                  <Star className={cn("inline size-3 fill-current", starColor)} /> {viewTeamName}'s record with it
                  {viewingEnemy && " (the team you're banning against)"}
                </span>
              )}
              {banning && assist.suggestions && (
                <span>
                  <Ban className="inline size-3 text-bad" /> <b className="text-foreground">Best ban</b> would help {enemyName} most
                  next
                </span>
              )}
              <span className="text-muted-foreground/70">Recent {gamesWord}, patch {session.patch} and the 4 before</span>
                </div>
                </TooltipContent>
              </Tooltip>
            </div>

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
            <ScrollArea className="h-[clamp(200px,calc(100dvh-36rem),640px)] pr-3">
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

        {assist.scoutPanels && <ScoutPanel side="red" {...panelProps} hidden={scouting} />}
      </div>

      <section aria-label="Draft board" className="grid gap-2">
        <BanRow
          draft={draft}
          idx={idx}
          banningSide={!paused && step?.type === "ban" ? step.side : undefined}
          hover={step?.type === "ban" ? shownHover : undefined}
          countdown={timed && humanTurn && step?.type === "ban" && timeLeft <= LOW_TIME ? timeLeft : undefined}
        />
        <PickStrip
          draft={draft}
          idx={idx}
          showLanes={!!trade}
          pickingSide={!paused && step?.type === "pick" ? step.side : undefined}
          hover={step?.type === "pick" ? shownHover : undefined}
          tradable={{ blue: canTrade && humans.includes("blue") && !trade?.ready.blue, red: canTrade && humans.includes("red") && !trade?.ready.red }}
          selected={trade?.selected}
          onSlot={onSlot}
          scores={assist.liveScore ? { blue: live.blue.total, red: live.red.total } : undefined}
          phase={phaseLabel}
          timer={
            paused
              ? undefined
              : trade
              ? { left: trade.secondsLeft, total: TRADE_PHASE_SECONDS, side: undefined, note: canTrade ? `trades close in ${trade.secondsLeft - TRADE_LOCK_SECONDS}s` : "runes and spells" }
              : step
                ? {
                    left: timeLeft,
                    total: clock,
                    untimed: !timed,
                    side: step.side,
                    note: isAiTurn ? "thinking…" : `${session.nicknames[step.side]} ${step.type}s`,
                    human: humanTurn ? { action: step.type, hoverName: hovered && !draft.taken.includes(hovered) ? idx.name(hovered) : undefined } : undefined,
                  }
                : undefined
          }
        />
      </section>
    </div>
  );
}

// ---------- broadcast layout pieces ----------

const mirror = <T,>(xs: T[], side: Side) => (side === "red" ? [...xs].reverse() : xs);

/** Team bars across the top: blue on the left, red on the right, mirrored. */
function TopBars(props: {
  idx: StatsIndex;
  names: Record<Side, string>;
  subtitles: Record<Side, string | undefined>;
  teams: Record<Side, { id: string; name: string } | undefined>;
  center: ReactNode;
}) {
  const bar = (side: Side) => {
    const blue = side === "blue";
    const team = props.teams[side];
    return (
      <div
        className={cn(
          "flex min-w-0 items-center gap-3 px-4 py-2.5",
          blue
            ? "bg-linear-to-r from-blue-side/35 to-blue-side/5 [clip-path:polygon(0_0,100%_0,94%_100%,0_100%)]"
            : "flex-row-reverse bg-linear-to-l from-red-side/35 to-red-side/5 text-right [clip-path:polygon(6%_0,100%_0,100%_100%,0_100%)]",
        )}
      >
        <span
          className={cn(
            "grid size-11 shrink-0 rotate-45 place-items-center rounded-md border-2",
            blue ? "border-blue-side bg-blue-side/20" : "border-red-side bg-red-side/20",
          )}
        >
          <span className="-rotate-45">
            {team ? (
              <TeamLogo id={team.id} name={team.name} className="size-7" />
            ) : (
              <span className={cn("text-sm font-black", sideText(side))}>{blue ? "B" : "R"}</span>
            )}
          </span>
        </span>
        <div className="min-w-0">
          <div className="truncate font-heading text-2xl font-black tracking-wide uppercase">{team?.name ?? props.names[side]}</div>
          <div className={cn("truncate text-xs", sideText(side))}>
            {team ? `${props.names[side]}${props.subtitles[side]?.startsWith("AI") ? ` · ${props.subtitles[side]}` : ""}` : props.subtitles[side] ?? (blue ? "Blue side" : "Red side")}
          </div>
        </div>
      </div>
    );
  };
  return (
    <header className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 overflow-hidden rounded-xl border bg-card">
      {bar("blue")}
      {props.center}
      {bar("red")}
    </header>
  );
}

/** Bans above the pick strip: 3 · gap · 2 per side (ban phase 1, ban phase 2), red mirrored. */
export function BanRow(props: {
  draft: DraftState;
  idx: StatsIndex;
  banningSide?: Side;
  hover?: ChampId;
  /** seconds left, shown over the slot being banned when time is low */
  countdown?: number;
}) {
  const group = (side: Side) => {
    const t = props.draft.teams[side];
    const slot = (i: number) => {
      const b = t.bans[i];
      const banning = props.banningSide === side && t.bans.length === i;
      const preview = banning ? props.hover : undefined;
      return (
        <div
          key={i}
          title={b ? `Banned: ${props.idx.name(b)}` : preview ? `Banning: ${props.idx.name(preview)}` : `Ban ${i + 1}`}
          className={cn(
            "relative grid size-11 place-items-center overflow-hidden rounded-md border border-border/60 bg-muted/30 xl:size-12",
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
          {banning && props.countdown !== undefined && <Countdown seconds={props.countdown} className="text-2xl" />}
        </div>
      );
    };
    // Blue reads outward-in: Bans [1][2][3] · [4][5]. Red mirrors it: [5][4] · [3][2][1] Bans.
    const label = (
      <span key="label" className="px-1 text-[0.65rem] font-semibold tracking-wider text-muted-foreground uppercase">
        Bans
      </span>
    );
    const gap = <span key="gap" className="w-4" aria-hidden />;
    const items =
      side === "blue"
        ? [label, ...[0, 1, 2].map(slot), gap, ...[3, 4].map(slot)]
        : [...[4, 3].map(slot), gap, ...[2, 1, 0].map(slot), label];
    return (
      <div className="flex items-center gap-1.5" aria-label={`${side} bans`}>
        {items}
      </div>
    );
  };
  return (
    <div className="flex items-end justify-between gap-4 px-1">
      {group("blue")}
      {group("red")}
    </div>
  );
}

/** The bottom strip: five portrait pick cards per team around a centre block, with the timer bar on top. */
export function PickStrip(props: {
  draft: DraftState;
  idx: StatsIndex;
  showLanes: boolean;
  pickingSide?: Side;
  hover?: ChampId;
  tradable: Record<Side, boolean>;
  selected?: { side: Side; lane: Lane };
  onSlot: (side: Side, l: Lane) => void;
  /** undefined = hidden until the result screen (Hard) */
  scores?: Record<Side, number>;
  phase: string;
  timer?: {
    left: number;
    total: number;
    side?: Side;
    note: string;
    thinking?: boolean;
    /** no clock (Easy): the bar stays full and no time is shown */
    untimed?: boolean;
    /** set on a human's draft turn: drives the countdown and the auto-lock warning */
    human?: { action: "pick" | "ban"; hoverName?: string };
  };
}) {
  const { timer } = props;
  const frac = timer ? (timer.untimed ? 1 : Math.max(0, Math.min(1, timer.left / timer.total))) : 0;
  /** Bar turns red and beats once a second (any running timer, including trading). */
  const low = !!timer && !timer.thinking && !timer.untimed && timer.left <= LOW_TIME && timer.left > 0;
  const human = low ? timer?.human : undefined;
  const critical = !!human && timer!.left <= CRITICAL_TIME;
  const autoLock = human
    ? human.hoverName
      ? `Auto-locks ${human.hoverName} in ${timer!.left}`
      : `Random ${human.action} in ${timer!.left}`
    : undefined;
  const half = (side: Side) => {
    const active = !!timer && (timer.side === side || timer.side === undefined);
    return (
      <div className={cn("relative overflow-hidden bg-border/60 transition-[height]", low ? "h-2.5" : "h-1.5")}>
        {active && (
          <div
            key={low ? timer!.left : "steady"}
            className={cn(
              "absolute inset-y-0 transition-[width] duration-1000 ease-linear",
              side === "blue" ? "right-0 bg-blue-side" : "left-0 bg-red-side",
              timer?.thinking && "animate-pulse",
              timer?.side === undefined && "bg-primary",
              low && "animate-tick-glow bg-bad motion-reduce:animate-none",
            )}
            style={{ width: `${frac * 100}%` }}
          />
        )}
      </div>
    );
  };

  const cards = (side: Side) => {
    const t = props.draft.teams[side];
    const slots = props.showLanes
      ? LANES.map((lane) => ({ key: lane, lane: lane as Lane | undefined, champ: t.picks[lane], picking: false }))
      : [0, 1, 2, 3, 4].map((i) => ({
          key: String(i),
          lane: undefined as Lane | undefined,
          champ: t.order[i],
          picking: props.pickingSide === side && t.order.length === i,
        }));
    return mirror(slots, side).map((slot) => {
      const preview = slot.picking ? props.hover : undefined;
      const c = slot.champ ?? preview;
      const lane = slot.lane;
      const offRole = !!slot.champ && !!lane && props.idx.roleGames(slot.champ, lane) < OFF_ROLE_GAMES;
      const selected = !!lane && props.selected?.side === side && props.selected.lane === lane;
      const clickable = props.tradable[side] && !!slot.champ && !!lane;
      const inner = (
        <>
          {c ? (
            <>
              <ChampionSplash id={c} name={props.idx.name(c)} className={preview ? "opacity-70" : undefined} />
              <span
                aria-hidden
                className={cn("absolute inset-0 bg-linear-to-t to-transparent to-50%", side === "blue" ? "from-blue-side/40" : "from-red-side/40")}
              />
              <span className="sr-only">{props.idx.name(c)}</span>
            </>
          ) : (
            <UserRound aria-hidden className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-muted-foreground/15" />
          )}
          {lane && (
            <span className="absolute top-1.5 left-1/2 grid size-8 -translate-x-1/2 place-items-center rounded-md bg-black/70 backdrop-blur-sm">
              <LaneIcon lane={lane} className="size-5" />
            </span>
          )}
          {offRole && (
            <span className="absolute inset-x-1 bottom-1.5 rounded bg-black/75 py-0.5 text-center text-[0.6rem] font-semibold text-bad uppercase">
              off-role
            </span>
          )}
          {slot.picking && human && <Countdown seconds={timer!.left} className="text-7xl" />}
          {slot.picking && (
            <span
              className={cn(
                "absolute inset-x-1 bottom-2 rounded bg-black/70 px-1 py-0.5 text-center text-xs font-semibold tracking-wider uppercase",
                critical ? "text-bad" : sideText(side),
              )}
            >
              {critical ? autoLock : "Selecting…"}
            </span>
          )}
        </>
      );
      const cls = cn(
        "relative h-[clamp(140px,21vh,250px)] min-w-0 overflow-hidden border-x border-black/40 bg-muted/30 text-left",
        slot.picking &&
          (human
            ? "ring-4 ring-bad ring-inset" // steady red ring; the countdown carries the motion
            : side === "blue"
              ? "animate-pulse ring-2 ring-blue-side ring-inset"
              : "animate-pulse ring-2 ring-red-side ring-inset"),
        clickable && "cursor-pointer transition hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        selected && "ring-4 ring-primary ring-inset",
      );
      return clickable ? (
        <button key={slot.key} title={c ? props.idx.name(c) : undefined} aria-pressed={selected} onClick={() => props.onSlot(side, lane!)} className={cls}>
          {inner}
        </button>
      ) : (
        <div key={slot.key} title={c ? props.idx.name(c) : undefined} className={cls}>
          {inner}
        </div>
      );
    });
  };

  const Caret = timer?.side === "red" ? ChevronRight : ChevronLeft;
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="grid grid-cols-[minmax(0,1fr)_clamp(130px,12vw,190px)_minmax(0,1fr)]">
        {half("blue")}
        <div className={cn("bg-border/60 transition-[height]", low ? "h-2.5" : "h-1.5")} />
        {half("red")}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_clamp(130px,12vw,190px)_minmax(0,1fr)]">
        <div className="grid grid-cols-5">{cards("blue")}</div>
        <div className="grid place-items-center border-x bg-background/80 px-2 py-3 text-center" aria-live="polite">
          <div className="grid gap-1">
            <div className="text-[0.65rem] font-semibold tracking-[0.2em] text-muted-foreground uppercase">{props.phase}</div>
            <div className="flex items-baseline justify-center gap-2 font-heading text-2xl font-black tabular-nums xl:text-3xl">
              <span className="text-blue-side">{props.scores ? props.scores.blue.toFixed(1) : "?"}</span>
              <span className="text-sm text-muted-foreground">vs</span>
              <span className="text-red-side">{props.scores ? props.scores.red.toFixed(1) : "?"}</span>
            </div>
            <div className="text-[0.6rem] tracking-widest text-muted-foreground uppercase">
              {props.scores ? "draft score" : "score revealed after the draft"}
            </div>
            {timer && (
              <div className="mt-1 grid justify-items-center gap-0.5">
                <div className="flex items-center gap-1 text-2xl font-bold tabular-nums">
                  {timer.side && <Caret className={cn("size-5", sideText(timer.side))} />}
                  <span className={cn(low && "text-bad", timer.untimed && "text-base font-semibold text-muted-foreground")}>
                    {timer.thinking ? "…" : timer.untimed ? "No clock" : `0:${String(Math.max(0, timer.left)).padStart(2, "0")}`}
                  </span>
                </div>
                <div className={cn("max-w-full truncate text-[0.65rem]", critical ? "font-semibold text-bad" : "text-muted-foreground")}>
                  {critical ? autoLock : timer.note}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-5">{cards("red")}</div>
      </div>
    </div>
  );
}

/** Big seconds-left number over the active slot; re-keyed each second so it pops in time. */
function Countdown(props: { seconds: number; className?: string }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
      <span
        key={props.seconds}
        className={cn(
          "animate-countdown-pop font-heading font-black text-bad tabular-nums [text-shadow:0_2px_12px_rgb(0_0_0/0.9)] motion-reduce:animate-none",
          props.className,
        )}
      >
        {props.seconds}
      </span>
    </span>
  );
}

function ScoutList(props: {
  title: string;
  hint?: string;
  rows: ScoutRow[];
  idx: StatsIndex;
  empty: string;
  onChampion: (c: ChampId) => void;
}) {
  return (
    <section className="grid gap-1.5">
      <h3 className="text-[0.65rem] font-semibold tracking-wider text-muted-foreground uppercase">
        {props.title}
        {props.hint && <span className="ml-1 font-normal normal-case">· {props.hint}</span>}
      </h3>
      {props.rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">{props.empty}</p>
      ) : (
        <ul className="grid gap-1">
          {props.rows.map((r) => (
            <li key={r.champ}>
              <button
                onClick={() => props.onChampion(r.champ)}
                disabled={r.taken}
                title={r.roleFilled ? "Their team has already filled this champion's role" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-sm enabled:hover:bg-accent disabled:opacity-45",
                  r.roleFilled && !r.taken && "opacity-55",
                )}
              >
                <ChampionIcon id={r.champ} name={props.idx.name(r.champ)} className={cn("size-7", r.taken && "grayscale")} />
                <span className={cn("min-w-0 flex-1 truncate", r.taken && "line-through")}>{props.idx.name(r.champ)}</span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    r.taken ? "text-muted-foreground" : r.tone === "good" ? "text-good" : r.tone === "bad" ? "text-bad" : "text-foreground",
                  )}
                >
                  {r.taken ? "gone" : r.roleFilled ? "role filled" : r.label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SCORE_PARTS: { key: keyof ScoreBreakdown; label: string }[] = [
  { key: "champStrength", label: "Strength" },
  { key: "laneMatchups", label: "Matchups" },
  { key: "synergy", label: "Synergy" },
  { key: "side", label: "Side" },
  { key: "teamHistory", label: "Team history" },
];

const sidePts = (wr: number) => (wr - 0.5) * 100;
const pctText = (wr: number) => `${(wr * 100).toFixed(1)}%`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;

interface ScoreLine {
  text: string;
  pts: number;
}

/**
 * What each live-score part means, how it's worked out (mirrors scoreTeam in @draft-vs/shared),
 * and the picks behind the current number.
 */
export function explainScore(idx: StatsIndex, d: DraftState, side: Side, team?: string): Record<keyof ScoreBreakdown, { about: string; how: string; lines: ScoreLine[]; empty: string }> {
  const mine = d.teams[side];
  const theirs = d.teams[side === "blue" ? "red" : "blue"];
  const picked = LANES.flatMap((l) => (mine.picks[l] ? [[l, mine.picks[l]!] as [Lane, ChampId]] : []));
  const teamName = team ? idx.teamName(team) : undefined;

  const strength = picked.map(([lane, c]) => {
    const wr = team ? idx.teamWinRate(team, c, lane) : idx.winRate(c, lane);
    const off = idx.roleGames(c, lane) < W.offRoleMinGames;
    return {
      text: `${idx.name(c)} (${lane}) ${pctText(wr)}${off ? `, off-role −${W.offRolePenalty}` : ""}`,
      pts: (sidePts(wr) - (off ? W.offRolePenalty : 0)) * W.champStrength,
    };
  });
  const matchups = picked.flatMap(([lane, c]) => {
    const foe = theirs.picks[lane];
    if (!foe) return [];
    const m = idx.laneMatchup(lane, c, foe);
    return [{ text: `${idx.name(c)} vs ${idx.name(foe)} (${lane}) ${pctText(m.wr)} · ${Math.round(m.games)} games`, pts: sidePts(m.wr) * W.laneMatchups }];
  });
  const synergy: ScoreLine[] = [];
  for (let i = 0; i < picked.length; i++)
    for (let j = i + 1; j < picked.length; j++) {
      const a = picked[i]![1];
      const b = picked[j]![1];
      const p = idx.synergyOf(a, b);
      synergy.push({ text: `${idx.name(a)} + ${idx.name(b)} ${pctText(p.wr)} · ${Math.round(p.games)} games`, pts: sidePts(p.wr) * W.synergy });
    }
  const history = team
    ? LANES.flatMap((l) => {
        const c = theirs.picks[l];
        if (!c) return [];
        const r = idx.teamRecord(team, c);
        return [{ text: `vs ${idx.name(c)}: ${pctText(idx.teamVsRate(team, c))} (${r.vsWins}–${r.vsGames - r.vsWins})`, pts: sidePts(idx.teamVsRate(team, c)) * W.teamHistory }];
      })
    : [];
  const sideVal = (side === "blue" ? 1 : -1) * sidePts(idx.sideWr) * W.side * 0.5;
  const byImpact = (xs: ScoreLine[]) => [...xs].sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)).slice(0, 5);

  return {
    champStrength: {
      about: teamName
        ? `How well ${teamName} does on each of these champions in their lane. Comfort picks the team wins with score higher.`
        : "How strong each of your champions is in its lane on this patch.",
      how: `Each pick adds (win rate − 50%) × 100.${teamName ? " The team's own record is pulled toward the general win rate, so a few games don't swing it much." : ""} A champion rarely played in its lane loses ${W.offRolePenalty}.`,
      lines: byImpact(strength),
      empty: "No picks yet.",
    },
    laneMatchups: {
      about: "How your champion does against the enemy champion in the same lane.",
      how: "Each lane where both teams have picked adds (your win rate in that matchup − 50%) × 100. Matchups with few games are pulled toward 50%.",
      lines: byImpact(matchups),
      empty: "Counts once both teams have a champion in the same lane.",
    },
    synergy: {
      about: "How well your champions win together.",
      how: `Every pair of your champions adds (their win rate as duo − 50%) × 100 × ${W.synergy}. Rare duos are pulled toward 50%.`,
      lines: byImpact(synergy),
      empty: "Counts from your second pick.",
    },
    side: {
      about: `Blue side wins ${pctText(idx.sideWr)} of games in this data.`,
      how: "Half of the blue-side edge goes to blue and the same amount comes off red. It's fixed for the whole draft.",
      lines: [{ text: `${side === "blue" ? "Blue" : "Red"} side`, pts: sideVal }],
      empty: "",
    },
    teamHistory: {
      about: `${teamName ?? "Your team"}'s record when the opponent played each of these champions.`,
      how: `Each enemy pick adds (your win rate against it − 50%) × 100 × ${W.teamHistory}, pulled toward 50% when there are few games.`,
      lines: byImpact(history),
      empty: "Counts once the enemy picks.",
    },
    total: { about: "", how: "", lines: [], empty: "" },
  };
}

export type ScoreExplanation = ReturnType<typeof explainScore>[keyof ScoreBreakdown];

/** Tooltip body for one score part: what it means, how it's worked out, and the picks behind it. */
export function ScorePartTip(props: { label: string; value: number; info: ScoreExplanation; who?: string }) {
  const x = props.info;
  return (
    <>
      <b>
        {props.label}
        {props.who ? ` · ${props.who}` : ""} · {signed(props.value)}
      </b>
      <span>{x.about}</span>
      <span className="opacity-70">{x.how}</span>
      {x.lines.length ? (
        <span className="grid gap-0.5 border-t border-current/20 pt-1.5">
          {x.lines.map((l) => (
            <span key={l.text} className="flex justify-between gap-3 tabular-nums">
              <span className="min-w-0 truncate">{l.text}</span>
              <span className={cn("shrink-0 font-semibold", l.pts > 0.05 ? "text-green-700" : l.pts < -0.05 ? "text-red-600" : "opacity-70")}>{signed(l.pts)}</span>
            </span>
          ))}
        </span>
      ) : (
        x.empty && <span className="border-t border-current/20 pt-1.5 italic">{x.empty}</span>
      )}
    </>
  );
}

/** Tooltip body for the draft score total. */
export function TotalTip(props: { live?: boolean }) {
  return (
    <>
      <b>{props.live ? "Live draft score" : "Draft score"}</b>
      <span>
        Starts at 50 and adds the parts{props.live ? " below. It updates with every pick; lanes are a best guess until the trading phase." : " above."}
      </span>
      <span className="opacity-70">
        Compare it with the other team: a 20-point lead is about a 73% win chance. Win rates with few games are pulled toward 50%, so parts with little data stay near 0.
      </span>
    </>
  );
}

function LiveScore(props: { score: ScoreBreakdown; pro: boolean; idx: StatsIndex; draft: DraftState; side: Side; team?: string }) {
  const parts = SCORE_PARTS.filter((p) => props.pro || p.key !== "teamHistory");
  const info = explainScore(props.idx, props.draft, props.side, props.team);
  // Open toward the board, away from the screen edge.
  const tipSide = props.side === "blue" ? "right" : "left";
  return (
    <section className="grid gap-1.5">
      <Tooltip delayDuration={1000}>
        <TooltipTrigger asChild>
          <h3 tabIndex={0} className="w-fit cursor-help text-[0.65rem] font-semibold tracking-wider text-muted-foreground uppercase">
            Live score · <span className="text-foreground tabular-nums">{props.score.total.toFixed(1)}</span>
          </h3>
        </TooltipTrigger>
        <TooltipContent side={tipSide} className="grid max-w-72 gap-1 text-left">
          <TotalTip live />
        </TooltipContent>
      </Tooltip>
      {parts.map((p) => {
        const v = props.score[p.key];
        const w = Math.min(50, (Math.abs(v) / 20) * 50);
        const x = info[p.key];
        return (
          <Tooltip key={p.key} delayDuration={1000}>
            <TooltipTrigger asChild>
              <div tabIndex={0} className="-mx-1 flex cursor-help items-center gap-2 rounded px-1 text-xs hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none">
                <span className="w-20 shrink-0 text-muted-foreground">{p.label}</span>
                <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                  <span
                    className={cn("absolute inset-y-0 transition-all duration-500", v >= 0 ? "left-1/2 bg-good" : "right-1/2 bg-bad")}
                    style={{ width: `${w}%` }}
                  />
                </span>
                <span className={cn("w-9 shrink-0 text-right tabular-nums", v > 0 ? "text-good" : v < 0 ? "text-bad" : "text-muted-foreground")}>
                  {v > 0 ? "+" : ""}
                  {v.toFixed(1)}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side={tipSide} className="grid max-w-80 gap-1.5 text-left">
              <ScorePartTip label={p.label} value={v} info={x} />
            </TooltipContent>
          </Tooltip>
        );
      })}
    </section>
  );
}

function ScoutPanel(props: {
  side: Side;
  draft: DraftState;
  idx: StatsIndex;
  live: ReturnType<typeof scoreDraft>;
  trade: boolean;
  step: ReturnType<typeof currentStep>;
  viewer: Side;
  /** off: no ban targets or counter picks (vs Friend with helpers off); partners and live score stay */
  counters: boolean;
  teamIds?: Partial<Record<Side, string>>;
  names: Record<Side, string>;
  onChampion: (c: ChampId) => void;
  /** the scouting report takes over before the draft */
  hidden?: boolean;
}) {
  const { side, draft, idx } = props;
  if (props.hidden) return <div className="hidden xl:block" aria-hidden />;
  const team = props.teamIds?.[side];
  const pro = !!team;
  const mine = side === props.viewer;
  const banPhase = props.step?.type === "ban";
  const blocks: ReactNode[] = [];
  const list = (key: string, title: string, rows: ScoutRow[], empty: string, hint?: string) =>
    blocks.push(<ScoutList key={key} title={title} hint={hint} rows={rows} idx={idx} empty={empty} onChampion={props.onChampion} />);

  if (!props.trade && props.step) {
    if (banPhase) {
      if (!mine && !props.counters) {
        // helpers off: no ban targets
      } else if (pro) list("comfort", mine ? "Your comfort picks" : "Their comfort picks", comfortPicks(idx, draft, team!, 5, side), "No games in the data.", mine ? "protect" : "ban these");
      else if (!mine) list("banned", "Most banned", mostBanned(idx, draft), "No ban data.", "this patch");
    } else if (mine) {
      const first = draft.teams[side].order[0];
      list("partners", "Best partners", bestPartners(idx, draft, side), "Pick a champion to see who pairs well.", first ? `with ${draft.teams[side].order.map((c) => idx.name(c)).slice(-2).join(", ")}` : undefined);
    } else if (props.counters) {
      if (pro) list("struggles", "Struggles against", strugglesAgainst(idx, draft, team!), "No clear weak spots in the data.");
      else list("strong", "Strongest now", strongestNow(idx, draft), "Not enough games.", "this patch");
      const groups = answersTo(idx, draft, props.viewer);
      if (groups.length)
        blocks.push(
          <section key="answers" className="grid gap-2">
            <h3 className="text-[0.65rem] font-semibold tracking-wider text-muted-foreground uppercase">Answers to their picks</h3>
            {groups.map((g) => (
              <ScoutList
                key={g.enemy}
                title={`vs ${idx.name(g.enemy)}`}
                hint={g.lane}
                rows={g.answers}
                idx={idx}
                empty=""
                onChampion={props.onChampion}
              />
            ))}
          </section>,
        );
    }
  }
  if (mine || props.trade)
    blocks.push(
      <LiveScore key="live" score={props.live[side]} pro={pro} idx={idx} draft={props.draft} side={side} team={props.teamIds?.[side]} />,
    );

  return (
    <aside
      aria-label={`${side} scouting`}
      className={cn(
        "hidden content-start gap-4 rounded-xl border-t-4 bg-card p-4 xl:grid",
        side === "blue" ? "border-t-blue-side" : "border-t-red-side",
      )}
    >
      <div className={cn("text-xs font-semibold tracking-wider uppercase", sideText(side))}>
        {mine && !props.trade ? "Your scouting" : `${props.names[side]} scouting`}
      </div>
      {blocks}
    </aside>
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
  /** Hard hides scores until the result screen */
  showScores: boolean;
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
            <span className="text-muted-foreground">
              Fix any off-role picks and play the lane matchups.{props.showScores ? " Your score updates live." : ""}
            </span>
          </div>
        ) : (
          <div className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
            Trades are locked. Setting runes and Summoner Spells…
          </div>
        )}

        <ul className="grid gap-2">
          {props.humans.map((side) => {
            const delta = props.scores[side] - trade.startScores[side];
            if (!props.showScores)
              return (
                <li key={side} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <b className={sideText(side)}>{props.names[side]}</b>
                  {trade.ready[side] ? (
                    <Badge className="h-8 px-3">
                      <Check /> Ready
                    </Badge>
                  ) : (
                    <Button onClick={() => props.onReady(side)} disabled={!canTrade}>
                      <Check data-icon="inline-start" /> Lock in
                    </Button>
                  )}
                </li>
              );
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

/**
 * Easy mode (Pro draft): a full scouting report before the draft starts, with no clock.
 * Each team's comfort picks and the champions it struggles against, plus three plain tips.
 */
function ScoutingReport(props: {
  idx: StatsIndex;
  draft: DraftState;
  teamIds: Partial<Record<Side, string>>;
  names: Record<Side, string>;
  viewer: Side;
  /** seconds per turn once the draft starts; null = untimed (Easy) */
  turnSeconds: number | null;
  onStart: () => void;
}) {
  const { idx, draft } = props;
  const column = (side: Side) => {
    const team = props.teamIds[side];
    if (!team) return null;
    const mine = side === props.viewer;
    return (
      <section
        key={side}
        className={cn("grid content-start gap-4 rounded-xl border-t-4 bg-background/40 p-4", side === "blue" ? "border-t-blue-side" : "border-t-red-side")}
      >
        <div className="flex items-center gap-3">
          <TeamLogo id={team} name={idx.teamName(team)} className="size-10" />
          <div className="min-w-0">
            <div className="truncate font-heading text-xl font-black uppercase">{idx.teamName(team)}</div>
            <div className={cn("text-xs", sideText(side))}>{mine ? "Your team" : "Opponent"} · {side === "blue" ? "Blue side, picks first" : "Red side, picks last"}</div>
          </div>
        </div>
        <ScoutList
          title="Comfort picks"
          hint={mine ? "you're best with these" : "ban these"}
          rows={comfortPicks(idx, draft, team, 6)}
          idx={idx}
          empty="No games in the data."
          onChampion={() => {}}
        />
        <ScoutList
          title="Struggles against"
          hint={mine ? "watch out for these" : "pick these"}
          rows={strugglesAgainst(idx, draft, team, 4)}
          idx={idx}
          empty="No clear weak spots in the data."
          onChampion={() => {}}
        />
      </section>
    );
  };
  return (
    <Card className="gap-4 py-5 animate-in fade-in duration-500">
      <CardHeader className="px-5">
        <CardTitle className="flex items-center gap-2 text-2xl">
          <Search className="size-5 text-primary" /> Scouting report
        </CardTitle>
        <p className="text-sm text-muted-foreground">{props.turnSeconds === null
            ? "Take your time: there's no clock on Easy. Press START DRAFT when you're ready."
            : `Take your time: the ${props.turnSeconds}-second clock starts when you press START DRAFT.`}</p>
      </CardHeader>
      <CardContent className="grid gap-4 px-5">
        <div className="grid gap-3 md:grid-cols-2">
          {column("blue")}
          {column("red")}
        </div>
        <ul className="grid gap-1.5 rounded-lg border bg-accent/30 px-4 py-3 text-sm sm:grid-cols-3">
          <li>
            <Ban className="mr-1.5 inline size-4 text-bad" />
            Ban their comfort picks first.
          </li>
          <li>
            <Star className="mr-1.5 inline size-4 text-primary" />
            Pick what your team wins with (★ on the cards).
          </li>
          <li>
            <ArrowLeftRight className="mr-1.5 inline size-4 text-primary" />
            Don't worry about lanes: you can swap after the picks.
          </li>
        </ul>
        <Button size="lg" onClick={props.onStart} className="h-14 justify-self-center px-12 text-xl font-black tracking-wide">
          START DRAFT
        </Button>
      </CardContent>
    </Card>
  );
}
