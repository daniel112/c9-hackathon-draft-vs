import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, Ban, Check, Info, Search, Star, X } from "lucide-react";
import {
  DEFAULT_WEIGHTS as W,
  goodPickTabs,
  LANES,
  TRADE_PHASE_SECONDS,
  aiMove,
  aiTrade,
  createRng,
  currentStep,
  filterPool,
  championBanner,
  answersTo,
  type AnswerGroup,
  panelEntries,
  scoreParts,
  statPanels,
  type GoodPickTab,
  type GoodPickTabList,
  type PanelEntry,
  type PanelKind,
  isDraftDone,
  newDraft,
  pickChampion,
  planAiTurn,
  comfortPicks,
  strugglesAgainst,
  scoreDraft,
  swapLanes,
  tradesOpen,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  patchLabel,
  type StatsIndex,
  type ScoreBreakdown,
  type ScoutRow,
  type TradeMove,
  type Banner,
} from "@draft-vs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ClickTip } from "../components/ClickTip";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { ChampionSplash } from "../components/ChampionSplash";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
/** At or below this, the screen edges glow and the clock and slot say what will be locked in. */
const CRITICAL_TIME = 5;

/**
 * What the player gets to see. The AI drafts at full strength on every level; the help level only
 * changes how much help you get.
 */
interface Assist {
  /** untimed scouting report before the draft (Pro draft only) */
  scoutingPeriod: boolean;
  /** suggested bans and "Best ban" tags */
  suggestions: boolean;
  /** draft scores during the draft (always shown on the result screen) */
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
export const sideText = (s: Side) => (s === "blue" ? "text-blue-side" : "text-red-side");
const enemyOf = (s: Side): Side => (s === "blue" ? "red" : "blue");

export function Draft(props: { session: Session; idx: StatsIndex; onDone: (d: DraftState) => void; onQuit: () => void }) {
  const { session, idx } = props;
  const rng = useMemo(() => createRng(session.seed), [session.seed]);
  const [draft, setDraft] = useState(() => newDraft(session.patch, session.playerSide, session.teamIds));
  // Champion grid filters. All three reset after a lock in, so every turn starts from the full pool.
  const [query, setQuery] = useState("");
  /** by usual position (most-played lane in this data) */
  const [position, setPosition] = useState<Lane | "all">("all");
  /** Pro draft: only show champions the viewed team has played */
  const [teamPool, setTeamPool] = useState(false);
  const clearFilters = () => {
    setQuery("");
    setPosition("all");
    setTeamPool(false);
  };
  const assist = session.mode === "local" && session.helpers === false ? LOCAL_NO_HELPERS : ASSIST[session.mode];
  /** Seconds per turn; null on Easy (untimed: no countdown, no auto lock-in). */
  const turnSeconds = assist.turnSeconds;
  const timed = turnSeconds !== null;
  /** The clock a turn starts on. Untimed games keep the real clock only to pace the AI. */
  const clock = turnSeconds ?? REAL_TURN_SECONDS;
  const [timeLeft, setTimeLeft] = useState(clock);
  /** Champion the current human has clicked (hovered) but not locked in yet. */
  const [hovered, setHovered] = useState<ChampId>();
  /** The Good picks tab the player last chose; kept for the whole draft. */
  const [pickTab, setPickTab] = useState<GoodPickTab>("strongest");
  /** What the AI is hovering on its turn (shown in its ban or pick slot like a human hover). */
  const [aiHover, setAiHover] = useState<ChampId>();
  /** Quit takes two clicks, so a stray one doesn't end the draft. */
  const [quitArmed, setQuitArmed] = useState(false);

  const [trade, setTrade] = useState<Trade>();
  /**
   * Pro draft against the AI (every help level): a scouting period before the draft, with no clock,
   * so players can read both teams' reports. START DRAFT (or Enter) ends it.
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
  const live = scoreDraft(idx, draft);
  const humans: Side[] = session.mode === "local" ? ["blue", "red"] : [session.playerSide];
  const aiSide: Side | undefined = session.mode === "local" ? undefined : enemyOf(session.playerSide);
  const canTrade = !!trade && tradesOpen(trade.secondsLeft);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const finished = useRef(false);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    props.onDone(latestDraft.current);
  };

  /** The champion grid's scroll position, kept across the AI's moves (see `act`). */
  const gridScroll = useRef<HTMLDivElement>(null);
  const lastScroll = useRef(0);
  /** Whether the champion grid has more cards below what it shows (for the "More champions" cue). */
  const [more, setMore] = useState(false);
  const updateMore = () => {
    const el = gridScroll.current;
    setMore(!!el && el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  };
  const keepScroll = useRef(false);
  // After every ban or pick, put the grid's scroll where it belongs. Without this, scroll snapping follows the
  // card it was snapped to, and a taken card moves to the end of the list, so the grid jumped to the bottom.
  // Snapping is off while the position is set (else Chrome re-snaps to the card it followed) and back on a frame later.
  useLayoutEffect(() => {
    const el = gridScroll.current;
    if (!el) return;
    el.style.scrollSnapType = "none";
    el.scrollTop = keepScroll.current ? lastScroll.current : 0;
    const raf = requestAnimationFrame(() => (el.style.scrollSnapType = ""));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.taken.length]);

  /** Bans and picks. Picks have no lane until the trading phase (lanes are fitted behind the scenes for scoring). */
  const act = (champ: ChampId) => {
    if (!step) return;
    const next = pickChampion(idx, draft, champ);
    // The AI's move never undoes what the player is doing: their peek (unless the AI just took it), their
    // filters and where they had scrolled all stay. A human's own lock-in starts the next turn fresh.
    const byAi = step.side === aiSide;
    keepScroll.current = byAi;
    setDraft(next);
    if (!byAi || hovered === champ) setHovered(undefined);
    setAiHover(undefined);
    if (!byAi) clearFilters();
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
      if (!isAiTurn) act(lockable ?? aiMove(idx, draft, "easy", rng).champ);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, step, isAiTurn, paused]);

  // Trading: the AI makes its trades shortly after the phase starts.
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

  /** Click one of your champions, then another, to trade their lanes. */
  const onSlot = (side: Side, l: Lane) => {
    if (!trade || !canTrade || !humans.includes(side) || trade.ready[side]) return;
    const sel = trade.selected;
    if (!sel || sel.side !== side) return setTrade({ ...trade, selected: { side, lane: l } });
    if (sel.lane !== l) setDraft((d) => swapLanes(d, side, sel.lane, l));
    setTrade({ ...trade, selected: undefined });
  };

  const humanTurn = !!step && !isAiTurn && !paused;
  /** The human's hover, if it can still be locked in. */
  const lockable = hovered && !draft.taken.includes(hovered) ? hovered : undefined;
  /** The hover previewed in the slot being filled: yours on your turn, the AI's on its turn. */
  const shownHover = humanTurn ? hovered : isAiTurn && !paused ? aiHover : undefined;
  const lockIn = () => {
    if (humanTurn && lockable) act(lockable);
  };
  // Enter locks in the hovered champion. With the keyboard focus on a champion in the grid it locks in
  // that one; on any other control (search, filters, Quit) Enter belongs to that control.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || intro) return; // the intro handles its own keys
      const el = e.target instanceof Element ? e.target : undefined;
      const focused = el?.closest("[data-champ]")?.getAttribute("data-champ");
      if (focused) {
        e.preventDefault(); // or the cell's own click would hover it again on the next turn
        if (humanTurn) act(focused);
      } else if (el?.closest("button, input")) return;
      else if (scouting) startDraft();
      else lockIn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** The human whose turn it is (vs Friend: the current drafter; vs AI: you). */
  const actingSide: Side = session.mode === "local" ? (step?.side ?? session.playerSide) : session.playerSide;
  /** A human is banning right now. */
  const banning = step?.type === "ban" && !isAiTurn;
  /**
   * Pro draft: whose champions the team pool filter keeps. When picking, your own team's;
   * when banning, the opposing team's, so you can see what they play.
   */
  const viewTeam = session.teamIds?.[banning ? enemyOf(actingSide) : actingSide];
  /**
   * On the AI's turn the player can still click champions to read their numbers (a peek: no Lock in).
   * The banner shows the peek, from the player's side as if picking; otherwise the hover being previewed.
   */
  const peek = isAiTurn && !paused && hovered && !draft.taken.includes(hovered) ? hovered : undefined;
  // vs the AI the hover line only ever shows the player's own champion: the AI's hovers show in its slot, never
  // here, so they can't replace what the player is reading. vs Friend it shows whoever is drafting.
  const bannerChamp = peek ?? (aiSide && isAiTurn ? undefined : shownHover);
  /**
   * The banner's point of view. vs the AI always the player's, so it reads the same every turn (with the
   * other team's record against the champion); vs Friend the drafting side on a pick, the other side on a
   * ban (what they'd do with it).
   */
  const bannerView: Side = peek || session.mode !== "local" ? actingSide : step?.type === "ban" ? enemyOf(step.side) : (step?.side ?? actingSide);
  // Taken champions go last (still shown, greyed), so the rows you can see are ones you can pick.
  const visible = filterPool(idx, draft, { query, position, team: teamPool ? viewTeam : undefined }).sort((a, b) => Number(a.taken) - Number(b.taken));

  /** Pro draft with pro teams (Solo queue has none: Solo queue panels, no Team history). */
  const teams = session.source === "pro" && !!session.teamIds;
  /** The stat panels for the human whose turn it is (vs Friend: whoever is drafting), left to right. */
  const panelKinds = step && !paused && !trade ? statPanels(assist, step.type, teams, session.mode !== "local") : [];
  const panels = useMemo(
    () => panelKinds.filter((k) => k !== "score").map((kind) => ({ kind, entries: panelEntries(idx, draft, actingSide, kind) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idx, draft, actingSide, panelKinds.join()],
  );
  /** One short note per champion card: a best ban, an answer to an enemy pick, or why it's a good pick. */
  const hints = useMemo(() => {
    const m = new Map<ChampId, { text: string; tone: "good" | "bad" | "even"; ban?: boolean }>();
    if (!step || paused || trade) return m;
    const set = (c: ChampId, h: { text: string; tone: "good" | "bad" | "even"; ban?: boolean }) => void (m.has(c) || m.set(c, h));
    for (const p of panels) if (p.kind === "bestBans") for (const e of p.entries) set(e.champ, { text: `Best ban ${e.value}`, tone: "bad", ban: true });
    if (assist.counters && step.type === "pick")
      for (const g of answersTo(idx, draft, actingSide, 3, 5)) for (const a of g.answers) set(a.champ, { text: `↑ ${a.label} vs ${idx.name(g.enemy)}`, tone: "good" });
    for (const p of panels)
      if (p.kind === "goodPicks")
        for (const e of p.entries) set(e.champ, { text: e.reason === "Strongest pick right now" ? "Strongest pick" : e.reason, tone: e.reason === "Comfort pick" ? "even" : "good" });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panels, draft, actingSide, step?.type, assist.counters, paused, !!trade]);
  /**
   * The champion grid shows whole rows only and fills its column: it fits as many rows of at least `CARD_H`
   * as the height allows, then stretches them to use all of it (so it lines up with the scouting rails).
   * `CARD_H` is low so the stretch stays small; the splash art fills whatever height a card gets.
   */
  const [gridRows, setGridRows] = useState<{ height: number; rowH: number }>();
  const gridObserver = useRef<ResizeObserver>(undefined);
  const gridBox = useCallback((el: HTMLDivElement | null) => {
    gridObserver.current?.disconnect();
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight;
      const rows = Math.max(1, Math.floor((h + 8) / (CARD_H + 8)));
      setGridRows({ height: Math.max(h, CARD_H), rowH: Math.max(CARD_H, (h - 8 * (rows - 1)) / rows) });
    });
    ro.observe(el);
    gridObserver.current = ro;
  }, []);
  /** Clicking a champion in a panel hovers it, clearing any filter that hides it in the grid. */
  const hoverFromPanel = (c: ChampId) => {
    if (paused || draft.taken.includes(c)) return;
    if (!visible.some((v) => v.champ === c)) clearFilters();
    setHovered(c);
  };
  // The "More champions" cue follows the list and the grid's size, not only scrolling.
  useEffect(() => {
    updateMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.length, gridRows, draft.taken.length, step?.type]);
  // Keep the hovered champion in view in the grid (a panel click may hover one further down).
  useEffect(() => {
    if (hovered) document.querySelector(`[data-champ="${hovered}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hovered]);

  const phaseLabel = scouting
    ? "Scouting report"
    : trade
      ? "Trading phase"
      : !step
        ? "Draft complete"
        : step.index < 6
          ? "Ban phase 1"
          : step.index < 12
            ? "Pick phase 1"
            : step.index < 16
              ? "Ban phase 2"
              : "Pick phase 2";

  const aiSideTeam = aiSide ? session.teamIds?.[aiSide] : undefined;
  const myTeam = session.teamIds?.[session.playerSide];

  const low = timed && timeLeft <= LOW_TIME && timeLeft > 0;
  const urgent = timed && humanTurn && timeLeft <= CRITICAL_TIME && timeLeft > 0;
  /** Said by the clock and the slot being filled in the last seconds of a human turn. */
  const autoLock = !urgent || !step
    ? undefined
    : lockable
      ? `Auto-locks ${idx.name(lockable)} in ${timeLeft}`
      : `Random ${step.type} in ${timeLeft}`;
  /** Whose turn the clock shows: "Your", "AI's", or the drafter's name vs Friend. */
  const turnWho = !step ? "" : session.mode === "local" ? `${session.nicknames[step.side]}'s` : isAiTurn ? "AI's" : "Your";

  /** The side drafting right now (none before the draft, in the scouting report or the trading phase). */
  const activeSide = !paused && !trade && step ? step.side : undefined;
  const turnOf = (side: Side): TurnState | undefined => (!activeSide ? undefined : side !== activeSide ? "idle" : isAiTurn ? "ai" : "you");
  const turnLabel = !step ? undefined : isAiTurn ? "AI's turn" : session.mode === "local" ? `${session.nicknames[step.side]}'s turn` : "Your turn";

  /** Team name for a side: its pro team, else the player's nickname. */
  const nameOf = (side: Side) => (session.teamIds?.[side] ? idx.teamName(session.teamIds[side]!) : session.nicknames[side]);
  /**
   * Who drafts each team, said big on its plate so a first-timer sees at once which side and colour is
   * theirs: "You" (filled) and "AI" (outlined) vs the AI; each player's name (filled) vs Friend.
   */
  const badgeOf = (side: Side): { text: string; mine: boolean } =>
    session.mode === "local" ? { text: session.nicknames[side], mine: true } : side === session.playerSide ? { text: "You", mine: true } : { text: "AI", mine: false };
  /** Whose bans a row is, for its label: "Your", "AI", or "Dana's" vs Friend. */
  const ownerOf = (side: Side) => (session.mode === "local" ? `${session.nicknames[side]}'s` : side === session.playerSide ? "Your" : "AI");
  const plate = (side: Side) => (
    <TeamPlate side={side} team={session.teamIds?.[side]} name={nameOf(side)} badge={badgeOf(side)} turn={turnOf(side)} turnLabel={turnLabel} />
  );
  const board = (side: Side) => {
    const filling = !paused && step?.side === side ? step : undefined;
    return (
      <TeamBoard
        side={side}
        idx={idx}
        draft={draft}
        filling={filling && { type: filling.type, hover: shownHover, warning: autoLock, seconds: autoLock ? timeLeft : undefined, warningShort: autoLock && (lockable ? "Auto-lock" : `Random ${step!.type}`) }}
        trading={trade && { tradable: canTrade && humans.includes(side) && !trade.ready[side], selected: trade.selected?.side === side ? trade.selected.lane : undefined }}
        onSlot={(l) => onSlot(side, l)}
        turn={turnOf(side)}
        owner={ownerOf(side)}
      />
    );
  };
  const leftRail = panelKinds.some((k) => k === "goodPicks" || k === "bestBans" || k === "score");
  const rightRail = panelKinds.some((k) => k === "struggles" || k === "comfort" || k === "strongest" || k === "mostBanned");
  /**
   * The two stat rails. vs the AI each sits under its own team (yours under your plate, the AI's under its
   * plate), so on red side they swap and need no title. vs Friend yours stays left and follows the turn, titled.
   */
  const railsSwapped = session.mode !== "local" && actingSide === "red";
  const pickTabs = useMemo(
    () => (panelKinds.includes("goodPicks") ? goodPickTabs(idx, draft, actingSide) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [panelKinds.join(), draft, actingSide],
  );
  const scoutRail = leftRail && step && (
    <ScoutRail
                    side={actingSide}
                    label={session.mode === "local" ? `${session.nicknames[actingSide]} scouting` : "Your scouting"}
                    titled={session.mode === "local"}
                    edge={railsSwapped ? "right" : "left"}
                    kinds={panelKinds.filter((k) => k === "goodPicks" || k === "bestBans")}
                    pickTabs={pickTabs}
                    pickTab={pickTab}
                    onPickTab={setPickTab}
                    panels={panels}
                    idx={idx}
                    onChampion={hoverFromPanel}
                    score={
                      panelKinds.includes("score")
                        ? { mine: live[actingSide], theirs: live[enemyOf(actingSide)].total, draft, team: session.teamIds?.[actingSide], teams }
                        : undefined
                    }
                  />
  );
  const opponentRail = rightRail && step && (
    <OpponentRail
                    kinds={panelKinds.filter((k) => k === "struggles" || k === "comfort" || k === "strongest" || k === "mostBanned")}
                    panels={panels}
                    idx={idx}
                    side={enemyOf(actingSide)}
                    team={teams ? session.teamIds?.[enemyOf(actingSide)] : undefined}
                    name={nameOf(enemyOf(actingSide))}
                    answers={step.type === "pick" && assist.counters ? answersTo(idx, draft, actingSide, 2, 2) : []}
                    onChampion={hoverFromPanel}
                    titled={session.mode === "local"}
                  />
  );
  /**
   * vs Friend: one rail per team, under its own plate (blue left, red right), the same all draft: its best bans
   * during a ban phase and its comfort picks. No titles; the record lines carry the team's logo.
   */
  const friendRails = session.mode === "local" && teams && assist.scoutPanels && !!step && !paused && !trade;
  const teamRails = useMemo(
    () =>
      friendRails && step
        ? (["blue", "red"] as Side[]).map((side) => ({
            side,
            bans: step.type === "ban" && assist.suggestions ? panelEntries(idx, draft, side, "bestBans") : undefined,
            // "comfort" lists the other side's team's comfort picks, so ask from the enemy's side for this team's own.
            comfort: assist.counters ? panelEntries(idx, draft, enemyOf(side), "comfort") : undefined,
          }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [friendRails, idx, draft, step?.type, assist.suggestions, assist.counters],
  );
  const teamRail = (side: Side) => {
    const r = teamRails.find((t) => t.side === side);
    if (!r || (!r.bans && !r.comfort)) return undefined;
    return <TeamRail key={side} side={side} team={session.teamIds?.[side]} name={nameOf(side)} bans={r.bans} comfort={r.comfort} idx={idx} onChampion={hoverFromPanel} />;
  };
  const [firstRail, secondRail] = friendRails
    ? [teamRail("blue"), teamRail("red")]
    : railsSwapped
      ? [opponentRail, scoutRail]
      : [scoutRail, opponentRail];

  return (
    // Fills the window under the app's padding and footer, so nothing scrolls the page.
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-160 flex-col gap-3">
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

      {/* Header: the two teams, and between them the phase, the clock, the data source and Quit. */}
      {/* The scouting report shows both teams itself, so the plates step aside and it fits without scrolling. */}
      <header className={cn("shrink-0", scouting ? "flex justify-center" : "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-6")}>
        {!scouting && plate("blue")}
        <div className="grid min-w-64 content-center justify-items-center gap-1">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <h2 className="section-heading" aria-live="polite">
              {phaseLabel}
            </h2>
            · {session.source === "soloq" ? "Solo queue" : "Pro draft"} · {patchLabel(session.patch)}
            <Button
              variant={quitArmed ? "destructive" : "ghost"}
              size="xs"
              className="h-7 text-sm"
              // The second click of a double-click (detail 2) doesn't count as the confirming click.
              onClick={(e) => (quitArmed && e.detail < 2 ? props.onQuit() : setQuitArmed(true))}
              onBlur={() => setQuitArmed(false)}
              onMouseLeave={() => setQuitArmed(false)}
            >
              <X data-icon="inline-start" /> {quitArmed ? "Click again to quit" : "Quit"}
            </Button>
          </div>
          {trade ? (
            <Clock
              label="Trading"
              seconds={trade.secondsLeft}
              low={trade.secondsLeft <= LOW_TIME}
              note="Swap lanes until time runs out"
            />
          ) : (
            step &&
            !scouting && (
              <Clock
                who={turnWho}
                label={step.type}
                seconds={timed ? timeLeft : undefined}
                low={low}
                warning={autoLock}
                note={humanTurn ? (hovered ? "Enter to lock in" : `Click a champion to ${step.type}`) : "Thinking…"}
              />
            )
          )}
        </div>
        {!scouting && plate("red")}
      </header>

      {/* Body: your scouting · the champions · the other team's scouting. The scouting report and
          the trading phase take the whole body. */}
      <div className="min-h-0 flex-1">
        {scouting ? (
          <div className="h-full overflow-y-auto">
            <ScoutingReport idx={idx} draft={draft} teamIds={session.teamIds!} names={session.nicknames} viewer={actingSide} turnSeconds={turnSeconds} onStart={startDraft} />
          </div>
        ) : trade ? (
          <LaneFaceOff
            trade={trade}
            canTrade={canTrade}
            humans={humans}
            aiSide={aiSide}
            names={session.nicknames}
            draft={draft}
            scores={{ blue: live.blue.total, red: live.red.total }}
            showScores={assist.liveScore}
            showMatchups={assist.counters}
            idx={idx}
            onSlot={onSlot}
            onReady={(side) => setTrade({ ...trade, ready: { ...trade.ready, [side]: true }, selected: undefined })}
            onStart={finish}
          />
        ) : (
          step && (
            <div
              className={cn(
                "grid h-full gap-4",
                firstRail && secondRail
                  ? "grid-cols-[280px_minmax(0,1fr)_280px]"
                  : firstRail
                    ? "grid-cols-[280px_minmax(0,1fr)]"
                    : secondRail
                      ? "grid-cols-[minmax(0,1fr)_280px]"
                      : "grid-cols-1",
              )}
            >
              {firstRail}

              <main className="flex min-h-0 min-w-0 flex-col gap-3">
                {/* Search, team pool and position filter. */}
                <div className="flex shrink-0 items-center gap-2">
                  <div className="relative w-full max-w-80 min-w-0">
                    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="h-11 rounded-none pr-11 pl-10 text-base focus-visible:border-selection focus-visible:ring-selection/40 md:text-base"
                      placeholder="Search champion"
                      aria-label="Search champion"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      // Escape clears the search too, so the keyboard has the same quick way out.
                      onKeyDown={(e) => e.key === "Escape" && query && (e.stopPropagation(), setQuery(""))}
                      disabled={paused}
                    />
                    {query && (
                      // One click clears the search; focus goes back to the box so you can type the next name.
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={(e) => {
                          setQuery("");
                          (e.currentTarget.previousElementSibling as HTMLInputElement | null)?.focus();
                        }}
                        className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-selection/50"
                      >
                        <X className="size-5" />
                      </button>
                    )}
                  </div>
                  {viewTeam && (
                    <button
                      type="button"
                      aria-pressed={teamPool}
                      disabled={paused}
                      onClick={() => setTeamPool(!teamPool)}
                      className={cn(FILTER, "shrink-0 gap-2 px-3 whitespace-nowrap", teamPool && FILTER_ON)}
                    >
                      <Star aria-hidden className={cn("size-5", teamPool && "fill-current")} />
                      {banning ? "Their pool" : "Team pool"}
                    </button>
                  )}
                  <ToggleGroup
                    type="single"
                    value={position}
                    onValueChange={(v) => v && setPosition(v as Lane | "all")}
                    disabled={paused}
                    aria-label="Filter by position"
                    spacing={1}
                    className="ml-auto"
                  >
                    {(["all", ...LANES] as const).map((l) => (
                      <ToggleGroupItem
                        key={l}
                        value={l}
                        aria-label={l === "all" ? "All positions" : l}
                        className={cn(FILTER, "min-w-11 px-2 data-[state=on]:border-selection data-[state=on]:bg-selection/15 data-[state=on]:text-foreground")}
                      >
                        {l === "all" ? "All" : <LaneIcon lane={l} className="size-6" />}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>

                <HoverLine
                  banner={
                    bannerChamp
                      ? championBanner(idx, draft, bannerChamp, {
                          view: bannerView,
                          whose: bannerView === actingSide ? "your" : "their",
                          team: session.source === "pro" ? session.teamIds?.[bannerView] : undefined,
                          enemyTeam: session.source === "pro" && session.mode !== "local" ? session.teamIds?.[enemyOf(actingSide)] : undefined,
                          // Ban phases (yours or the AI's turn): how good they are with it, so it doesn't flip mid-phase.
                          ban: step?.type === "ban",
                          counters: assist.counters,
                        })
                      : undefined
                  }
                  prompt={humanTurn ? `Click a champion to see its numbers, then lock in your ${step.type}.` : "The AI is choosing… Click any champion to see its numbers."}
                  lockIn={humanTurn && lockable ? { label: `Lock in ${step.type}`, onClick: lockIn } : undefined}
                />

                {/* Champion cards with their numbers. The grid's height is a whole number of rows
                    (measured), and scrolling snaps to rows, so half a card never shows. */}
                <div ref={gridBox} className="relative min-h-0 flex-1">
                  <div
                    ref={gridScroll}
                    onScroll={(e) => {
                      lastScroll.current = e.currentTarget.scrollTop;
                      updateMore();
                    }}
                    className="scroll-slim grid snap-y snap-mandatory grid-cols-[repeat(auto-fill,minmax(140px,1fr))] content-start gap-2 overflow-y-auto pr-2"
                    style={{ height: gridRows?.height, gridAutoRows: gridRows?.rowH ?? CARD_H }}
                  >
                    {visible.length === 0 && (
                      <div className="col-span-full grid justify-items-center gap-2 py-8">
                        <p className="text-base text-muted-foreground">No champions match these filters.</p>
                        <Button variant="outline" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      </div>
                    )}
                    {visible.map(({ champ: c, taken }) => {
                      const hint = hints.get(c);
                      return (
                        <div key={c} className="relative snap-start">
                          <button
                            type="button"
                            data-champ={c}
                            // Clickable on the AI's turn too, to read a champion's numbers; only Lock in (or Enter) locks in.
                            disabled={taken || paused}
                            onClick={() => setHovered(c)}
                            aria-pressed={hovered === c}
                            className={cn(
                              "group/card relative grid size-full content-end justify-items-center gap-0 overflow-hidden border bg-card px-1.5 pb-1.5 text-center outline-none",
                              "enabled:hover:border-white/40 focus-visible:ring-3 focus-visible:ring-selection/50 disabled:cursor-default",
                              taken ? "border-border opacity-25 grayscale" : hint?.tone === "bad" && hint.ban ? "border-bad/60" : "border-border",
                              hovered === c && !taken && "border-2 border-selection",
                            )}
                          >
                            {/* Splash art fills the card; a dark fade at the bottom keeps the text readable. */}
                            <ChampionSplash id={c} name="" lazy className="object-[center_20%] opacity-90 transition-[opacity,scale] duration-200 group-enabled/card:group-hover/card:scale-105 group-enabled/card:group-hover/card:opacity-100" />
                            <span aria-hidden className="absolute inset-0 bg-linear-to-t from-black/95 via-black/50 via-35% to-transparent to-65%" />
                            <span className="relative w-full truncate text-base leading-6 font-semibold [text-shadow:0_1px_2px_black]">{idx.name(c)}</span>
                            <span className="relative text-sm leading-5 text-white/75 tabular-nums">
                              Win {pct(idx.winRate(c))} · Pick {pct(idx.pickRate(c))}
                            </span>
                            {/* No hint: say when the numbers lean on older pro or solo queue games. */}
                            <span title={hint?.text} className={cn("relative w-full truncate text-sm leading-5 font-semibold", hint ? TONE_TEXT[hint.tone] || "text-muted-foreground" : "font-normal text-white/60")}>
                              {hint?.ban && <Ban aria-hidden className="mr-1 inline size-4 align-[-2px]" />}
                              {hint?.text ?? (idx.fewProGames(c) ? "Few pro games" : " ")}
                            </span>
                          </button>
                          {hovered === c && humanTurn && !taken && (
                            // Lock in on the card too (same as the hover line's button and Enter). A sibling, since the
                            // card is a button; it covers the hint line, which the hover line repeats in numbers.
                            // The second click of a double-click (detail 2) never locks in.
                            <Button size="action" onClick={(e) => e.detail < 2 && lockIn()} className="absolute inset-x-0.5 bottom-0.5 h-8 gap-1 px-1 text-base">
                              Lock in {step.type}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {more && (
                    // More cards below: a fade over the last row's edge and a small chip, gone at the end of the list.
                    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 grid h-14 place-items-end justify-center bg-linear-to-t from-background via-background/70 to-transparent pr-2">
                      <span className="mb-1 flex items-center gap-1 border border-border bg-background px-2 font-display text-sm font-bold tracking-wider text-muted-foreground uppercase">
                        More champions <ArrowDown className="size-4" />
                      </span>
                    </div>
                  )}
                </div>
              </main>

              {secondRail}
            </div>
          )
        )}
      </div>

      {/* Bans and picks along the bottom, the draft scores between them. Not during the scouting report
          (nothing is drafted yet, and the report needs the height to fit without scrolling) or trading
          (the lane face-off shows the picks, big). */}
      {!scouting && !trade && (
        <footer className="grid h-[clamp(124px,17dvh,216px)] shrink-0 grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)] gap-4">
          {board("blue")}
          <div className="grid content-center justify-items-center gap-1 border border-border bg-card px-2 text-center">
            <span className="section-heading">Draft score</span>
            {assist.liveScore ? (
              <span className="flex items-baseline gap-2 font-display text-4xl leading-none font-bold whitespace-nowrap tabular-nums">
                <span className="text-blue-side">{live.blue.total.toFixed(1)}</span>
                <span className="text-xl text-muted-foreground">vs</span>
                <span className="text-red-side">{live.red.total.toFixed(1)}</span>
              </span>
            ) : (
              <>
                <span className="font-display text-4xl leading-none font-bold whitespace-nowrap text-muted-foreground">? vs ?</span>
                <span className="text-sm text-muted-foreground">Revealed on the result</span>
              </>
            )}
          </div>
          {board("red")}
        </footer>
      )}
    </div>
  );
}

// ---------- layout pieces ----------

/** Whose turn it is, per team column: a human's, the AI's, or the other column's ("idle"). */
type TurnState = "you" | "ai" | "idle";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const TONE_TEXT = { good: "text-good", bad: "text-bad", even: "" } as const;

/** Score parts by their glossary names. */
const PART_LABEL: Record<keyof ScoreBreakdown, string> = {
  champStrength: "Champion strength",
  laneMatchups: "Lane matchups",
  synergy: "Team synergy",
  side: "Side advantage",
  teamHistory: "Team history",
  total: "Draft score",
};

/** Minimum height of a champion card in the grid (rows are this plus an 8 px gap). */
const CARD_H = 112;

/**
 * A list of panel entries that drops whole entries when the box is short (they wrap into a hidden column).
 * With `scroll` (Counters, which can be long) nothing is dropped: the list scrolls, with a scrollbar that's always visible.
 */
function EntryList(props: {
  entries: PanelEntry[];
  idx: StatsIndex;
  empty: string;
  onChampion: (c: ChampId) => void;
  /** whose record a "record on it" / "record vs it" line is: shown as the team's logo (else "Their") */
  recordOf?: { id: string; name: string };
  scroll?: boolean;
}) {
  const { idx } = props;
  if (!props.entries.length) return <p className="text-base text-muted-foreground">{props.empty}</p>;
  return (
    <ul
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-y-1",
        props.scroll ? "scroll-slim overflow-y-auto pr-2" : "flex-wrap content-start gap-x-8 overflow-hidden",
      )}
    >
      {props.entries.map((e) => (
        <li key={e.champ} className="w-full shrink-0">
          <button
            type="button"
            onClick={() => props.onChampion(e.champ)}
            className="flex h-11 w-full items-center gap-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-selection/50"
          >
            <ChampionIcon id={e.champ} name={idx.name(e.champ)} className="size-10 shrink-0 rounded-none" />
            <span className="grid min-w-0 flex-1 leading-5">
              <span className="flex min-w-0 justify-between gap-2 text-base font-semibold">
                <span className="truncate">{idx.name(e.champ)}</span>
                {e.value && <span className={cn("shrink-0 tabular-nums", e.tone && TONE_TEXT[e.tone])}>{e.value}</span>}
              </span>
              {/* Best bans have no reason line: the heading and the number say it. */}
              {e.reason && (
                <span className="flex min-w-0 items-center gap-1.5 text-base text-muted-foreground" data-reason>
                  {/^record (on|vs) it$/.test(e.reason) &&
                    (props.recordOf ? <TeamLogo id={props.recordOf.id} name={props.recordOf.name} className="size-5 shrink-0" /> : "Their")}
                  <span className="truncate">{e.reason}</span>
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const RAIL = "flex min-h-0 min-w-0 flex-col gap-4 border border-border border-t-3 bg-card px-4 py-3";
const PANEL_HEADING: Record<Exclude<PanelKind, "score">, string> = {
  goodPicks: "Good picks right now",
  bestBans: "Best bans",
  struggles: "Weak against",
  comfort: "Comfort picks",
  strongest: "Strongest right now",
  mostBanned: "Most banned",
};
/** What each Good picks tab means, behind the ⓘ by the heading (Comfort explains itself). */
const PICK_TAB_INFO: Partial<Record<GoodPickTab, ReactNode>> = {
  strongest: (
    <>
      <b>Best:</b> the champions that would raise your draft score lead the most if you picked them now. The number is how many
      points your lead would grow, adding up champion strength, lane matchups, team synergy and your team&apos;s record.
    </>
  ),
  counters: (
    <>
      <b>Counters:</b> champions that won most often in lane against each of the other team&apos;s picks, for every lane you
      still have to fill (their latest pick first; scroll for the rest). The % is their win rate in that matchup, from pro games
      plus Diamond+ solo queue games (each solo queue game counts half).
    </>
  ),
  synergy: (
    <>
      <b>Synergy:</b> champions that won most often alongside the champions you&apos;ve already picked. The % is their win rate
      together in pro games.
    </>
  ),
};

/** A small ⓘ button that opens a short explanation on click (or after a hover). */
function InfoTip(props: { label: string; side: "left" | "right"; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={props.label}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            setOpen((o) => !o);
          }}
          className="grid size-6 place-items-center text-muted-foreground normal-case outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-selection/50"
        >
          <Info className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={props.side} className="max-w-72 text-left font-sans text-sm leading-relaxed font-normal tracking-normal normal-case">
        <p>{props.children}</p>
      </TooltipContent>
    </Tooltip>
  );
}

const PICK_TAB_EMPTY: Record<GoodPickTab, string> = {
  strongest: "Nothing stands out yet.",
  counters: "No clear counters to their picks in your open roles.",
  synergy: "Pick a champion first to see who pairs well with it.",
  comfort: "No comfort picks left for your open roles.",
};
const PANEL_EMPTY: Record<Exclude<PanelKind, "score">, string> = {
  goodPicks: "Nothing stands out yet.",
  bestBans: "No ban would change much.",
  struggles: "No clear weak spots in the data.",
  comfort: "No comfort picks left for their open roles.",
  strongest: "Not enough games.",
  mostBanned: "No ban data.",
};

/** Left rail: suggestions for the human drafting now, and their draft score with its parts. */
function ScoutRail(props: {
  side: Side;
  label: string;
  /** show the label as a title (vs Friend, where the rail follows the turn); vs the AI its place says whose */
  titled: boolean;
  /** which edge of the screen the rail is on, so tooltips open inwards */
  edge: "left" | "right";
  /** "Good picks right now" as tabs, and the chosen one (kept across turns) */
  pickTabs: GoodPickTabList[];
  pickTab: GoodPickTab;
  onPickTab: (t: GoodPickTab) => void;
  kinds: PanelKind[];
  panels: { kind: PanelKind; entries: PanelEntry[] }[];
  idx: StatsIndex;
  onChampion: (c: ChampId) => void;
  score?: { mine: ScoreBreakdown; theirs: number; draft: DraftState; team?: string; teams: boolean };
}) {
  return (
    <aside aria-label={props.label} className={cn(RAIL, props.side === "blue" ? "border-t-blue-side" : "border-t-red-side")}>
      {props.titled && <span className={cn("truncate font-display text-lg font-bold tracking-wider uppercase", sideText(props.side))}>{props.label}</span>}
      {props.kinds.map((kind) => {
        if (kind === "goodPicks" && props.pickTabs.length) {
          const current = props.pickTabs.find((t) => t.tab === props.pickTab) ?? props.pickTabs[0]!;
          return (
            <section key={kind} className="flex min-h-0 flex-1 flex-col gap-2">
              <h3 className="section-heading flex items-center gap-1.5">
                {PANEL_HEADING.goodPicks}
                {PICK_TAB_INFO[current.tab] && <InfoTip label={`About ${current.label}`} side={props.edge === "left" ? "right" : "left"}>{PICK_TAB_INFO[current.tab]}</InfoTip>}
              </h3>
              <Tabs value={current.tab} onValueChange={(v) => props.onPickTab(v as GoodPickTab)}>
                {/* Underlined tabs: white text and a white bar on the chosen one, grey that brightens on hover for the rest. */}
                <TabsList variant="line" className="h-9 w-full justify-between gap-0 border-b border-border p-0">
                  {props.pickTabs.map((t) => (
                    <TabsTrigger
                      key={t.tab}
                      value={t.tab}
                      className="h-full flex-none rounded-none border-0 px-0.5 text-base text-muted-foreground after:bg-selection hover:text-foreground data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] dark:data-active:border-transparent dark:data-active:bg-transparent dark:data-active:text-foreground"
                    >
                      {t.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <EntryList entries={current.entries} idx={props.idx} empty={PICK_TAB_EMPTY[current.tab]} onChampion={props.onChampion} scroll={current.tab === "counters"} />
            </section>
          );
        }
        return (
          <section key={kind} className="flex min-h-0 flex-1 flex-col gap-1.5">
            <h3 className="section-heading">{PANEL_HEADING[kind as Exclude<PanelKind, "score">]}</h3>
            <EntryList
              entries={props.panels.find((p) => p.kind === kind)?.entries ?? []}
              idx={props.idx}
              empty={PANEL_EMPTY[kind as Exclude<PanelKind, "score">]}
              onChampion={props.onChampion}
            />
          </section>
        );
      })}
      {props.score && <ScoreBars side={props.side} idx={props.idx} tipSide={props.edge === "left" ? "right" : "left"} {...props.score} />}
    </aside>
  );
}

/** The draft score for one side: both totals, then each score part as a bar around 0, with explanations on hover or click. */
function ScoreBars(props: { side: Side; idx: StatsIndex; tipSide: "left" | "right"; mine: ScoreBreakdown; theirs: number; draft: DraftState; team?: string; teams: boolean }) {
  const s = props.mine;
  const info = explainScore(props.idx, props.draft, props.side, props.team);
  return (
    <section className="mt-auto grid shrink-0 gap-1.5">
      <ClickTip>
        <TooltipTrigger asChild>
          <h3 tabIndex={0} className="section-heading w-fit cursor-help">
            Draft score <span className="text-foreground tabular-nums">{s.total.toFixed(1)}</span> vs <span className="tabular-nums">{props.theirs.toFixed(1)}</span>
          </h3>
        </TooltipTrigger>
        <TooltipContent side={props.tipSide} className="grid max-w-72 gap-1 text-left">
          <TotalTip live />
        </TooltipContent>
      </ClickTip>
      {scoreParts(props.teams).map((k) => {
        const v = s[k];
        return (
          <ClickTip key={k}>
            <TooltipTrigger asChild>
              <div
                tabIndex={0}
                className="grid h-6 cursor-help grid-cols-[minmax(0,1fr)_36px_44px] items-center gap-2 text-base hover:bg-selection/10 focus-visible:bg-selection/10 focus-visible:outline-none"
              >
                <span className="truncate">{PART_LABEL[k]}</span>
                <span aria-hidden className="relative h-1.5 bg-white/10">
                  <span className="absolute -inset-y-1 left-1/2 w-px bg-white/30" />
                  <span className={cn("absolute inset-y-0", v >= 0 ? "left-1/2 bg-good" : "right-1/2 bg-bad")} style={{ width: `${Math.min(50, (Math.abs(v) / 15) * 50)}%` }} />
                </span>
                <b className={cn("text-right tabular-nums", v > 0.05 ? "text-good" : v < -0.05 ? "text-bad" : "text-muted-foreground")}>{signed(v)}</b>
              </div>
            </TooltipTrigger>
            <TooltipContent side={props.tipSide} className="grid max-w-80 gap-1.5 text-left">
              <ScorePartTip label={PART_LABEL[k]} value={v} info={info[k]} />
            </TooltipContent>
          </ClickTip>
        );
      })}
    </section>
  );
}

/** vs Friend: one team's rail under its own plate: its best bans (ban phases only) and its comfort picks. */
function TeamRail(props: {
  side: Side;
  team?: string;
  name: string;
  bans?: PanelEntry[];
  comfort?: PanelEntry[];
  idx: StatsIndex;
  onChampion: (c: ChampId) => void;
}) {
  return (
    <aside aria-label={`${props.name} scouting`} className={cn(RAIL, props.side === "blue" ? "border-t-blue-side" : "border-t-red-side")}>
      {props.bans && (
        <section className="flex min-h-0 flex-1 flex-col gap-1.5">
          <h3 className="section-heading">{PANEL_HEADING.bestBans}</h3>
          <EntryList entries={props.bans} idx={props.idx} empty={PANEL_EMPTY.bestBans} onChampion={props.onChampion} />
        </section>
      )}
      {props.comfort && (
        <section className="flex min-h-0 flex-1 flex-col gap-1.5">
          <h3 className="section-heading">{PANEL_HEADING.comfort}</h3>
          <EntryList
            entries={props.comfort}
            idx={props.idx}
            empty="No comfort picks left for open roles."
            onChampion={props.onChampion}
            recordOf={props.team ? { id: props.team, name: props.name } : undefined}
          />
        </section>
      )}
    </aside>
  );
}

/** The other team's rail (right, or left when you are red vs the AI): what they play and struggle with, and answers to their picks. */
function OpponentRail(props: {
  kinds: PanelKind[];
  panels: { kind: PanelKind; entries: PanelEntry[] }[];
  idx: StatsIndex;
  side: Side;
  team?: string;
  name: string;
  answers: AnswerGroup[];
  onChampion: (c: ChampId) => void;
  /** show "Their scouting" (vs Friend); vs the AI the rail sits under the AI's team, which says whose */
  titled: boolean;
}) {
  const { idx } = props;
  return (
    <aside aria-label={`${props.name} scouting`} className={cn(RAIL, props.side === "blue" ? "border-t-blue-side" : "border-t-red-side")}>
      {/* The team's logo says whose; the full name is on hover, as long names don't fit. */}
      {props.titled && (
        <span className={cn("flex items-center gap-2 font-display text-lg font-bold tracking-wider uppercase", sideText(props.side))} title={props.name}>
          {props.team && <TeamLogo id={props.team} name={props.name} className="size-6 shrink-0" />}
          Their scouting
        </span>
      )}
      {props.kinds.map((kind) => (
        <section key={kind} className="flex min-h-0 flex-1 flex-col gap-1.5">
          <h3 className="section-heading">{PANEL_HEADING[kind as Exclude<PanelKind, "score">]}</h3>
          <EntryList
            entries={props.panels.find((p) => p.kind === kind)?.entries ?? []}
            idx={idx}
            empty={PANEL_EMPTY[kind as Exclude<PanelKind, "score">]}
            onChampion={props.onChampion}
            recordOf={props.team ? { id: props.team, name: props.name } : undefined}
          />
        </section>
      ))}
      {props.answers.length > 0 && (
        <section className="grid shrink-0 gap-1.5">
          <h3 className="section-heading">Answers to their picks</h3>
          {props.answers.map((g) => (
            <div key={g.enemy} className="grid gap-0.5">
              <span className="text-base text-muted-foreground">
                vs <b className="text-foreground">{idx.name(g.enemy)}</b> · {g.lane}
              </span>
              {g.answers.map((a) => (
                <button
                  key={a.champ}
                  type="button"
                  onClick={() => props.onChampion(a.champ)}
                  className="flex h-9 items-center gap-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-selection/50"
                >
                  <ChampionIcon id={a.champ} name={idx.name(a.champ)} className="size-8 shrink-0 rounded-none" />
                  <span className="min-w-0 flex-1 truncate text-base font-semibold">{idx.name(a.champ)}</span>
                  <span className="text-base font-semibold text-good tabular-nums">{a.label}</span>
                </button>
              ))}
            </div>
          ))}
        </section>
      )}
    </aside>
  );
}

/**
 * The hovered champion in two lines above the grid: name, usual position, pick and ban rates, its stat
 * tiles, and Lock in. With nothing hovered it says what to do.
 */
function HoverLine(props: { banner?: Banner; prompt: string; lockIn?: { label: string; onClick: () => void } }) {
  const b = props.banner;
  return (
    <section
      aria-label="Hovered champion"
      aria-live="polite"
      className={cn("flex h-18 shrink-0 items-center gap-4 border px-3", b ? "border-selection bg-selection/5" : "border-border bg-card")}
    >
      {!b ? (
        <p className="w-full text-center text-lg text-muted-foreground">{props.prompt}</p>
      ) : (
        <>
          <ChampionIcon id={b.champ} name={b.name} className="size-12 shrink-0 rounded-none" />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="shrink-0 font-display text-3xl leading-none font-extrabold uppercase italic">{b.name}</span>
              <span className="truncate text-base text-muted-foreground">
                {/* Kept short so it fits one line: no pick and ban rates when both are 0%, short ones beside the pro games note. */}
                {[
                  b.usualLane && `Usually ${b.usualLane === "bot" ? "bot lane" : b.usualLane}`,
                  (pct(b.pickRate) !== "0%" || pct(b.banRate) !== "0%") &&
                    (b.lowData ? `Pick ${pct(b.pickRate)} · Ban ${pct(b.banRate)}` : `Picked in ${pct(b.pickRate)} · Banned in ${pct(b.banRate)}`),
                  b.lowData && (b.games ? `Only ${b.games} pro ${b.games === 1 ? "game" : "games"}` : "No pro games") + (b.soloq ? "" : ": rough numbers"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {/* Tiles that don't fit wrap onto a hidden second line, so none is ever cut in half. */}
            <ul className="flex h-6 flex-wrap gap-x-6 overflow-hidden text-base">
              {b.tiles.map((t) => (
                <li key={t.key} className="flex items-center gap-1.5 whitespace-nowrap">
                  <b className={cn("flex items-center tabular-nums", t.tone && TONE_TEXT[t.tone])}>
                    {t.tone === "good" && <ArrowUp aria-label="good" className="size-4" />}
                    {t.tone === "bad" && <ArrowDown aria-label="bad" className="size-4" />}
                    {t.value ?? <span aria-label="no data">–</span>}
                  </b>
                  <span className="text-muted-foreground">{t.label}</span>
                </li>
              ))}
            </ul>
          </div>
          {props.lockIn && (
            // The second click of a double-click (detail 2) never locks in.
            <Button size="action" onClick={(e) => e.detail < 2 && props.lockIn!.onClick()} className="shrink-0">
              {props.lockIn.label}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

/** Filter controls in the action bar: one look, white when on. */
const FILTER =
  "inline-flex h-11 items-center justify-center rounded-none border border-input bg-transparent text-base font-semibold text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:border-selection focus-visible:ring-3 focus-visible:ring-selection/40 disabled:pointer-events-none disabled:opacity-50";
const FILTER_ON = "border-selection bg-selection/15 text-foreground";

/** The clock with whose turn it is, and a line under it for what to do next or what a timeout will lock in. */
function Clock(props: { who?: string; label: string; seconds?: number; low: boolean; note: string; warning?: string }) {
  /** undefined = untimed turn (Easy): "No clock" instead of a countdown */
  const s = props.seconds === undefined ? undefined : Math.max(0, props.seconds);
  return (
    <div className="grid justify-items-center gap-1">
      <div className="flex items-baseline gap-3 font-display font-bold uppercase">
        <span className="flex gap-[0.35em] text-xl tracking-widest text-muted-foreground" aria-live="polite">
          {/* A long player name is cut short, never the "pick" or "ban" after it. */}
          {props.who && <span className="max-w-36 truncate">{props.who}</span>}
          <span>{props.label}</span>
        </span>
        <span
          // Re-keyed each second when time is low, so it beats with the countdown.
          key={props.low ? s : "steady"}
          role="timer"
          className={cn("text-5xl leading-none tabular-nums", s === undefined && "text-3xl text-muted-foreground", props.low && "animate-countdown-pop text-bad motion-reduce:animate-none")}
        >
          {s === undefined ? "No clock" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}
        </span>
      </div>
      <span className={cn("text-base leading-none", props.warning ? "font-semibold text-bad" : "text-muted-foreground")}>{props.warning ?? props.note}</span>
    </div>
  );
}

/**
 * One team's name plate in the header: side accent, logo, name, side and who drafts. While the team
 * drafts, its top bar thickens and breathes in the turn colour (white for a human, the side colour for
 * the AI) and a chip says whose turn it is; the other plate dims.
 */
function TeamPlate(props: { side: Side; team?: string; name: string; badge: { text: string; mine: boolean }; turn?: TurnState; turnLabel?: string }) {
  const { side, turn } = props;
  const red = side === "red";
  const active = turn === "you" || turn === "ai";
  const turnColor = turn === "you" ? "var(--selection)" : red ? "var(--red-side)" : "var(--blue-side)";
  const dim = turn === "idle" && "opacity-45";
  return (
    <section
      aria-label={`${side} team`}
      aria-current={active ? "step" : undefined}
      style={{ "--turn": turnColor } as React.CSSProperties}
      className={cn(
        "relative flex min-w-0 items-center gap-4 border-t-4 px-5 transition-opacity duration-500",
        red ? "flex-row-reverse border-red-side bg-linear-to-l from-red-side/15 text-right" : "border-blue-side bg-linear-to-r from-blue-side/20",
      )}
    >
      {active && <div aria-hidden className="absolute inset-x-0 -top-1 h-2.5 animate-turn-breathe bg-(--turn) motion-reduce:animate-none" />}
      {/* The other team's turn dims the logo, name and side line, never the badge: "You" must always be easy to find. */}
      {props.team && <TeamLogo id={props.team} name={props.name} className={cn("size-12 shrink-0 transition-opacity duration-500", dim)} />}
      <div className="grid min-w-0 gap-1 py-1.5">
        <div className={cn("flex min-w-0 items-center gap-3", red && "flex-row-reverse")}>
          <span className={cn("truncate font-display text-3xl leading-none font-bold uppercase transition-opacity duration-500", dim)}>{props.name}</span>
          {/* Whose team this is, in the team's colour: filled for a human ("You", or the player's name vs Friend), outlined for the AI. */}
          <span
            className={cn(
              "max-w-40 shrink-0 truncate border-2 px-2 font-display text-xl leading-7 font-extrabold tracking-wider uppercase",
              red ? "border-red-side" : "border-blue-side",
              props.badge.mine ? cn("text-background", red ? "bg-red-side" : "bg-blue-side") : sideText(side),
            )}
          >
            {props.badge.text}
          </span>
        </div>
        <span className={cn("flex items-center gap-1.5 truncate text-sm font-semibold transition-opacity duration-500", red && "justify-end", sideText(side), dim)}>
          {/* Side, colour and pick order in words: blue always picks first in pro draft order. */}
          {red ? "Red side · picks last" : "Blue side · picks first"}
          {active && props.turnLabel && (
            // The turn said in words too, so it never relies on the motion or the colour alone.
            <span className={cn("px-1.5 font-display text-sm leading-5 font-bold tracking-wider uppercase", turn === "you" ? "bg-selection text-background" : cn("text-background", red ? "bg-red-side" : "bg-blue-side"))}>
              {props.turnLabel}
            </span>
          )}
        </span>
      </div>
    </section>
  );
}

/**
 * One team's bans and picks along the bottom. The ban slot being filled blinks its frame; locked bans
 * are greyed and crossed out. The pick slot being filled has a white frame, says "Picking" and previews
 * the hover. In the trading phase the picks show their lane, and a human's picks are buttons.
 */
function TeamBoard(props: {
  side: Side;
  idx: StatsIndex;
  draft: DraftState;
  /** set when this team is banning or picking right now */
  /** `warning` and `seconds` are set in the last seconds of a human's turn (the auto lock-in countdown) */
  filling?: { type: "ban" | "pick"; hover?: ChampId; warning?: string; seconds?: number; warningShort?: string };
  /** set in the trading phase: picks show their lane and can be traded */
  trading?: { tradable: boolean; selected?: Lane };
  onSlot: (l: Lane) => void;
  turn?: TurnState;
  /** whose bans, for the row label: "Your", "AI", "Dana's" */
  owner: string;
}) {
  const { side, idx, filling } = props;
  const t = props.draft.teams[side];
  const red = side === "red";
  const label = "absolute inset-x-0 bottom-0 truncate bg-selection px-2 font-display font-bold text-background uppercase";

  const banSlots = [0, 1, 2, 3, 4].map((i) => {
    const active = filling?.type === "ban" && t.bans.length === i;
    const c = t.bans[i] ?? (active ? filling.hover : undefined);
    const banned = t.bans[i];
    return (
      <div
        key={i}
        aria-label={active ? "Banning" : banned ? `Banned: ${idx.name(banned)}` : undefined}
        className={cn(
          "relative size-11 shrink-0 overflow-hidden border bg-muted/40",
          active ? "animate-slot-blink border-2 border-selection motion-reduce:animate-none" : "border-border",
        )}
      >
        {c && <ChampionIcon id={c} name={idx.name(c)} className={cn("size-full rounded-none ring-0", !active && "opacity-60 grayscale")} />}
        {banned && (
          <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="h-0.5 w-[140%] -rotate-45 bg-bad" />
          </span>
        )}
      </div>
    );
  });

  const pickSlots = props.trading
    ? LANES.map((lane) => ({ key: lane, lane: lane as Lane | undefined, champ: t.picks[lane], active: false }))
    : [0, 1, 2, 3, 4].map((i) => ({ key: String(i), lane: undefined as Lane | undefined, champ: t.order[i], active: filling?.type === "pick" && t.order.length === i }));

  return (
    <section aria-label={`${side} draft`} className={cn("grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2 transition-opacity duration-500", props.turn === "idle" && "opacity-60")}>
      <div className={cn("flex items-center gap-1.5", red && "flex-row-reverse")} aria-label={`${side} bans`}>
        <span className={cn("section-heading mx-1 max-w-40 truncate", sideText(side))}>{props.owner} bans</span>
        {banSlots}
      </div>
      <div className="grid min-h-0 grid-cols-5 gap-1.5">
        {pickSlots.map((slot) => {
          const c = slot.champ ?? (slot.active ? filling?.hover : undefined);
          const lane = slot.lane;
          const offRole = !!slot.champ && !!lane && idx.roleGames(slot.champ, lane) < OFF_ROLE_GAMES;
          const selected = !!lane && props.trading?.selected === lane;
          const clickable = !!props.trading?.tradable && !!slot.champ && !!lane;
          const cls = cn(
            "@container-[size] relative min-h-0 overflow-hidden border bg-muted/40 text-left outline-none",
            slot.active || selected ? "border-2 border-selection" : "border-border",
            clickable && "transition hover:brightness-125 focus-visible:ring-3 focus-visible:ring-selection/50",
          );
          const inner = (
            <>
              {c && <ChampionSplash id={c} name={idx.name(c)} className={cn(slot.active && "opacity-60")} />}
              {lane && (
                <span className="absolute top-1.5 left-1.5 grid size-8 place-items-center bg-background/70">
                  <LaneIcon lane={lane} className="size-5" />
                </span>
              )}
              {offRole && <span className="absolute top-1.5 right-1.5 bg-background/75 px-1.5 text-sm font-semibold text-bad uppercase">− off-role</span>}
              {slot.active && filling?.warning ? (
                // Auto lock-in countdown: a big number that beats each second over the splash, and what happens at 0
                // in a dark label that wraps (never cut off). Sized to the slot (container query units); a slot under
                // 120 px tall only says "Auto-lock" (the splash behind shows which champion, the number the seconds).
                <span className="absolute inset-0 flex flex-col gap-1 p-1.5">
                  <span
                    key={filling.seconds}
                    aria-hidden
                    className="grid min-h-0 flex-1 animate-countdown-pop place-items-center font-display text-[clamp(2rem,55cqh,7rem)] leading-none font-extrabold text-bad/85 tabular-nums motion-reduce:animate-none"
                  >
                    {filling.seconds}
                  </span>
                  <span role="status" className="shrink-0 bg-black/85 px-1.5 py-0.5 text-center font-display text-sm leading-tight font-bold text-bad uppercase [@container(min-height:120px)]:hidden">
                    {filling.warningShort}
                  </span>
                  <span role="status" className="hidden shrink-0 bg-black/85 px-2 py-1 text-center font-display text-base leading-tight font-bold text-bad uppercase [@container(min-height:120px)]:block">
                    {filling.warning}
                  </span>
                </span>
              ) : (
                <>
                  {c && (
                    <span className={cn("absolute inset-x-2 truncate font-display text-xl leading-none font-bold uppercase text-shadow-lg", slot.active ? "bottom-7 text-foreground/80" : "bottom-1.5")}>
                      {idx.name(c)}
                    </span>
                  )}
                  {slot.active && <span className={cn(label, "text-base")}>Picking</span>}
                </>
              )}
            </>
          );
          return clickable ? (
            <button key={slot.key} type="button" aria-pressed={selected} onClick={() => props.onSlot(lane!)} className={cls}>
              {inner}
            </button>
          ) : (
            <div key={slot.key} className={cls}>
              {inner}
            </div>
          );
        })}
      </div>
    </section>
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
  const sideInfo = idx.sideEdge(side, team);
  const sideVal = sideInfo.edge * 100 * W.side * 0.5;
  const sideName = side === "blue" ? "Blue" : "Red";
  const rec = sideInfo.record;
  // The other team's side record is in its own score, not in this number: say so, with its value.
  const otherSide: Side = side === "blue" ? "red" : "blue";
  const otherTeam = d.teamIds?.[otherSide];
  const otherSideVal = idx.sideEdge(otherSide, otherTeam).edge * 100 * W.side * 0.5;
  const otherName = otherTeam ? idx.teamName(otherTeam) : "The other team";
  const byImpact = (xs: ScoreLine[]) => [...xs].sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)).slice(0, 5);

  return {
    champStrength: {
      about: teamName
        ? `How well ${teamName} does on each of these champions in their lane. Comfort picks the team wins with score higher.`
        : "How strong each of your champions is in its lane this season.",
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
      about: rec
        ? `${teamName} wins ${pctText(rec.games ? rec.wins / rec.games : rec.overall)} on ${side} side (${rec.wins}–${rec.games - rec.wins}) and ${pctText(rec.overall)} overall.`
        : `Blue side wins ${pctText(idx.sideWr)} of games in this data.`,
      how: rec
        ? `Half of how much better (or worse) the team does on this side than overall, in points. Few games on a side pull it toward the usual ${sideName.toLowerCase()}-side ${signed(sideInfo.general * 50)}. ${otherName}'s ${otherSide}-side record is counted the same way in its own score (${signed(otherSideVal)}), not in this number. It's fixed for the whole draft.`
        : "Half of the blue-side edge goes to blue and the same amount comes off red. It's fixed for the whole draft.",
      lines: [{ text: `${sideName} side`, pts: sideVal }],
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

/** Centre panel during the trading phase: the rule, how to swap, score changes, Ready buttons. */
/**
 * The trading phase, full height: one row per lane with each team's champion facing the other's and their lane
 * matchup between (a tug bar, blue's share from the left), so a swap shows at once what it does to every lane.
 * Click one of your champions, then another, to swap their lanes. Bans aren't shown: they no longer matter.
 */
function LaneFaceOff(props: {
  trade: Trade;
  canTrade: boolean;
  humans: Side[];
  aiSide?: Side;
  names: Record<Side, string>;
  draft: DraftState;
  scores: Record<Side, number>;
  /** Hard hides scores until the result screen */
  showScores: boolean;
  /** Hard hides the lane matchup numbers too (no counter info) */
  showMatchups: boolean;
  idx: StatsIndex;
  onSlot: (side: Side, lane: Lane) => void;
  onReady: (side: Side) => void;
  onStart: () => void;
}) {
  const { trade, canTrade, idx, draft } = props;
  const blue = draft.teams.blue.picks;
  const red = draft.teams.red.picks;

  /** One team's corner above its column: its score change and Lock in, or what the AI did. */
  const corner = (side: Side) => {
    const human = props.humans.includes(side);
    const delta = props.scores[side] - trade.startScores[side];
    return (
      <div className={cn("flex min-w-0 items-center gap-3", side === "red" && "flex-row-reverse")}>
        {human ? (
          trade.ready[side] ? (
            <Badge className="h-10 px-3 text-base">
              <Check /> Ready
            </Badge>
          ) : (
            <Button size="action" onClick={() => props.onReady(side)} disabled={!canTrade}>
              <Check data-icon="inline-start" /> Lock in{props.humans.length > 1 ? ` (${props.names[side]})` : ""}
            </Button>
          )
        ) : (
          <span className="truncate text-base text-muted-foreground">
            {!trade.aiDone
              ? "Looking at trades…"
              : trade.aiMoves.length
                ? `Traded ${trade.aiMoves.map((m) => `${idx.name(m.champ)} → ${m.to}`).join(", ")}`
                : "Kept its lanes"}
          </span>
        )}
        {human && props.showScores && Math.abs(delta) >= 0.05 && (
          <span className={cn("font-display text-2xl font-bold tabular-nums", delta > 0 ? "text-good" : "text-bad")}>
            {delta > 0 ? "+" : ""}
            {delta.toFixed(1)}
          </span>
        )}
      </div>
    );
  };

  const card = (side: Side, lane: Lane) => {
    const c = (side === "blue" ? blue : red)[lane];
    if (!c) return <div className="border border-border bg-muted/40" />;
    const tradable = canTrade && props.humans.includes(side) && !trade.ready[side];
    const selected = trade.selected?.side === side && trade.selected.lane === lane;
    const offRole = idx.roleGames(c, lane) < OFF_ROLE_GAMES;
    const isRed = side === "red";
    return (
      <button
        type="button"
        disabled={!tradable}
        aria-pressed={selected}
        aria-label={`${idx.name(c)}, ${lane}${tradable ? ", click to swap" : ""}`}
        onClick={() => props.onSlot(side, lane)}
        className={cn(
          "group/face relative min-h-0 overflow-hidden border bg-card outline-none",
          selected ? "border-2 border-selection" : "border-border",
          tradable && "cursor-pointer focus-visible:ring-3 focus-visible:ring-selection/50",
        )}
      >
        {/* Keyed by champion, so a swap slides the new one in from the lane it came from. */}
        <span key={c} className={cn("absolute inset-0 animate-in fade-in duration-300", isRed ? "slide-in-from-left-6" : "slide-in-from-right-6")}>
          <ChampionSplash
            id={c}
            name=""
            className={cn("object-[center_25%] opacity-85 transition-[opacity,scale] duration-200", tradable && "group-hover/face:scale-105 group-hover/face:opacity-100")}
          />
          <span aria-hidden className={cn("absolute inset-0 from-black/90 via-black/40 via-30% to-transparent to-60%", isRed ? "bg-linear-to-l" : "bg-linear-to-r")} />
          <span className={cn("absolute bottom-2 font-display text-3xl leading-none font-bold uppercase text-shadow-lg", isRed ? "right-3" : "left-3")}>
            {idx.name(c)}
          </span>
          {offRole && (
            <span className={cn("absolute top-2 bg-background/80 px-1.5 text-sm font-semibold text-bad uppercase", isRed ? "right-2" : "left-2")}>− off-role</span>
          )}
        </span>
        {/* Your champions say they can be swapped, on the side facing the lane; the chosen one says what's next. */}
        {tradable && (
          <span
            aria-hidden
            className={cn(
              "absolute top-2 flex items-center gap-1.5 border px-2 py-1 text-sm font-semibold transition-colors",
              isRed ? "left-2" : "right-2",
              selected ? "border-selection bg-selection text-background" : "border-white/40 bg-black/70 text-foreground group-hover/face:border-selection",
            )}
          >
            <ArrowLeftRight className="size-4" /> {selected ? "Pick another" : "Swap"}
          </span>
        )}
      </button>
    );
  };

  /** The lane between the two champions: its icon and name, then who wins it in past games. */
  const matchup = (lane: Lane) => {
    const b = blue[lane];
    const r = red[lane];
    const m = b && r ? idx.laneMatchup(lane, b, r) : undefined;
    const games = m ? Math.round(m.games) : 0;
    const bluePct = m ? Math.round(m.wr * 100) : 50;
    return (
      <div className="grid content-center justify-items-center gap-1.5 px-2 text-center">
        <span className="flex items-center gap-2 font-display text-lg font-bold text-muted-foreground uppercase">
          <LaneIcon lane={lane} className="size-6" /> {lane}
        </span>
        {props.showMatchups &&
          (games > 0 ? (
            <>
              <span className="flex w-full items-baseline justify-between font-display text-2xl leading-none font-bold tabular-nums">
                <span className={bluePct >= 50 ? "text-blue-side" : "text-muted-foreground"}>{bluePct}%</span>
                <span className={bluePct <= 50 ? "text-red-side" : "text-muted-foreground"}>{100 - bluePct}%</span>
              </span>
              <span className="flex h-2 w-full overflow-hidden bg-muted" aria-hidden>
                <span className="bg-blue-side transition-[width] duration-300" style={{ width: `${bluePct}%` }} />
                <span className="flex-1 bg-red-side" />
              </span>
              <span className="text-sm text-muted-foreground">
                {games} {games === 1 ? "game" : "games"}
              </span>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">No games yet</span>
          ))}
      </div>
    );
  };

  return (
    <section aria-label="Trading phase" className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-3 animate-in fade-in duration-500">
      <div className="grid grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] items-center gap-3">
        {corner("blue")}
        <div className="grid justify-items-center text-center">
          {props.showScores ? (
            <span className="flex items-baseline gap-2 font-display text-4xl leading-none font-bold whitespace-nowrap tabular-nums">
              <span className="text-blue-side">{props.scores.blue.toFixed(1)}</span>
              <span className="text-xl text-muted-foreground">vs</span>
              <span className="text-red-side">{props.scores.red.toFixed(1)}</span>
            </span>
          ) : (
            <span className="font-display text-4xl leading-none font-bold text-muted-foreground">? vs ?</span>
          )}
          {canTrade && props.humans.some((h) => !trade.ready[h]) ? (
            // The one thing to do here, so it stands out (white = your action), not a grey line under the score.
            <span className="mt-1.5 flex items-center gap-2 border border-selection px-3 py-1 text-base font-semibold whitespace-nowrap text-foreground">
              <ArrowLeftRight aria-hidden className="size-5" />
              {trade.selected ? "Click another to swap" : "Click two to swap"}
            </span>
          ) : (
            <span className="text-base text-muted-foreground">{canTrade ? "Locked in" : "Trading is over"}</span>
          )}
        </div>
        {corner("red")}
      </div>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] grid-rows-5 gap-x-3 gap-y-2">
        {LANES.map((lane) => (
          <Fragment key={lane}>
            {card("blue", lane)}
            {matchup(lane)}
            {card("red", lane)}
          </Fragment>
        ))}
      </div>
      {!canTrade && (
        <Button size="action" className="justify-self-center" onClick={props.onStart}>
          Start the game
        </Button>
      )}
    </section>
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
          <TeamLogo id={team} name={idx.teamName(team)} className="size-12 shrink-0" />
          <div className="grid min-w-0 gap-1">
            <div className="flex min-w-0 items-center gap-3">
              <span className="truncate font-display text-3xl leading-none font-bold uppercase">{idx.teamName(team)}</span>
              {/* Same badge as the team plates in the draft: which team is yours, in its colour. */}
              <span
                className={cn(
                  "shrink-0 border-2 px-2 font-display text-xl leading-7 font-extrabold tracking-wider uppercase",
                  side === "blue" ? "border-blue-side" : "border-red-side",
                  mine ? cn("text-background", side === "blue" ? "bg-blue-side" : "bg-red-side") : sideText(side),
                )}
              >
                {mine ? "You" : "AI"}
              </span>
            </div>
            <div className={cn("text-sm font-semibold", sideText(side))}>{side === "blue" ? "Blue side · picks first" : "Red side · picks last"}</div>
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
            ? "Take your time: there's no clock on Normal. Press START DRAFT when you're ready."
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
            Pick what your team wins with (the Team pool filter shows them).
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
