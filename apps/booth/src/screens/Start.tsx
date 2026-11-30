import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Flame, Info, Play, Swords, Trophy, Users, type LucideIcon } from "lucide-react";
import type { ChampId, Side, TeamInfo } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Mode } from "../App";
import { useLeaderboard } from "../lib/leaderboard";
import { TeamLogo } from "../components/TeamLogo";
import type { DataSource } from "../lib/stats";

export interface StartChoice {
  mode: Mode;
  nicknames: Record<Side, string>;
  /** where the numbers come from */
  source: DataSource;
  /** player 1's side; random by default */
  side: Side | "random";
  /** Pro draft: player 1's pro team (GRID team_id); Cloud9 by default */
  team?: string;
  /** Pro draft vs Friend: player 2's pro team; undefined = a random one (the default) */
  team2?: string;
  /** vs Friend: ban suggestions and counter picks (default on) */
  helpers?: boolean;
}

/** The AI drafts at full strength on every level; difficulty is how much help you get. */
const MODES: { id: Mode; label: string; sub: string; icon: LucideIcon; tip: string }[] = [
  { id: "easy", label: "Easy", sub: "Full help", icon: Bot, tip: "Scouting report, ban suggestions, live score and all stats" },
  { id: "normal", label: "Normal", sub: "Some help", icon: Bot, tip: "Scouting report and live score, no ban suggestions" },
  { id: "hard", label: "Hard", sub: "No help", icon: Flame, tip: "Scouting report only: no panels or suggestions in the draft, score revealed after it" },
  { id: "local", label: "Friend", sub: "Two players", icon: Users, tip: "Two players, one screen" },
];

const SOURCES: { id: DataSource; label: string; sub: string; icon: LucideIcon; tip: string }[] = [
  {
    id: "pro",
    label: "Pro",
    sub: "LCK · LEC · LTA",
    icon: Trophy,
    tip: "Pro matches from LCK, LEC, LTA and LCS. You play as a pro team against a random one.",
  },
  {
    id: "soloq",
    label: "Solo queue",
    sub: "Diamond+",
    icon: Swords,
    tip: "Ranked Solo/Duo games from Diamond+ players. What wins in high-elo ranked.",
  },
];

const SIDES: { id: Side | "random"; label: string; tip: string }[] = [
  { id: "random", label: "?", tip: "Random side" },
  { id: "blue", label: "Blue", tip: "Blue side: first pick" },
  { id: "red", label: "Red", tip: "Red side: last pick, counter-pick" },
];

const TILE =
  "h-auto rounded-lg! border-border/70 bg-background/40 whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-accent data-[state=on]:text-foreground";

const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 16);

/** Small ⓘ with the full explanation, so the screen itself stays short. */
function InfoTip(props: { children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label="More info"
          tabIndex={0}
          className="inline-grid size-4 place-items-center text-muted-foreground hover:text-foreground"
          onClick={(e) => e.stopPropagation()}
        >
          <Info className="size-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{props.children}</TooltipContent>
    </Tooltip>
  );
}

function Step(props: { n: number; label: string; tip?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <span className="grid size-5 place-items-center rounded-full bg-secondary text-[0.65rem] text-foreground">{props.n}</span>
        {props.label}
        {props.tip && <InfoTip>{props.tip}</InfoTip>}
      </h2>
      {props.children}
    </section>
  );
}

/** Two columns of slowly scrolling splash art: blue on the left, red on the right. */
function SplashWall(props: { champions: ChampId[] }) {
  const half = Math.ceil(props.champions.length / 2);
  const cols = [props.champions.slice(0, half), props.champions.slice(half)];
  return (
    <div aria-hidden className="absolute inset-0 grid grid-cols-2 gap-2 p-2 opacity-60">
      {cols.map((col, ci) => (
        <div key={ci} className="overflow-hidden">
          <div className={cn("grid gap-2 motion-reduce:animate-none", ci === 0 ? "animate-scroll-up" : "animate-scroll-down")}>
            {/* twice, for a seamless loop */}
            {[...col, ...col].map((c, i) => (
              <div key={i} className="relative h-28 overflow-hidden rounded-lg sm:h-36">
                <img src={`/icons/splash/${c}.jpg`} alt="" draggable={false} className="size-full object-cover object-[center_30%]" />
                <span className={cn("absolute inset-0 mix-blend-multiply", ci === 0 ? "bg-blue-side/45" : "bg-red-side/45")} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Start(props: {
  initial?: StartChoice;
  /** short description of the solo queue data, or undefined if none is available */
  soloqInfo?: string;
  /** short description of the pro data, e.g. "2025 & 2026 seasons · 1,720 games" */
  proInfo?: string;
  /** exact date range of the pro data (tooltip) */
  proDates?: string;
  /** pro teams to play as, and the default (Cloud9) */
  teams: TeamInfo[];
  defaultTeam?: string;
  /** champions for the background art (most played first) */
  heroChampions: ChampId[];
  onStart: (c: StartChoice) => void;
  onLeaderboard: () => void;
  /** TEMPORARY: Clash scouting mode */
  onClash?: () => void;
}) {
  const [p1, setP1] = useState(props.initial?.nicknames.blue ?? "");
  const [p2, setP2] = useState(props.initial?.nicknames.red ?? "");
  const [mode, setMode] = useState<Mode>(props.initial?.mode ?? "normal");
  const [source, setSource] = useState<DataSource>(props.initial?.source === "soloq" && props.soloqInfo ? "soloq" : "pro");
  const [side, setSide] = useState<Side | "random">(props.initial?.side ?? "random");
  const [team, setTeam] = useState<string | undefined>(props.initial?.team ?? props.defaultTeam);
  /** vs Friend: player 2's team, or random */
  const [team2, setTeam2] = useState<string>(props.initial?.team2 ?? RANDOM);
  /** Both players can't be the same team: taking player 2's team puts player 2 back on random. */
  const pickTeam = (id: string) => {
    setTeam(id);
    if (id === team2) setTeam2(RANDOM);
  };
  const [helpers, setHelpers] = useState(props.initial?.helpers ?? true);
  const [nameError, setNameError] = useState(false);
  const teamInfo = props.teams.find((t) => t.id === team);
  const friendTeams = mode === "local";
  const team2Info = friendTeams ? props.teams.find((t) => t.id === team2) : undefined;
  const top = useLeaderboard(10, "today", source);
  const showTeams = source === "pro" && props.teams.length > 0;

  const ok = clean(p1).length > 0 && (mode !== "local" || clean(p2).length > 0);
  const start = () => {
    if (!ok) {
      setNameError(true);
      return;
    }
    props.onStart({
      mode,
      source,
      side,
      team,
      team2: mode === "local" && team2 !== RANDOM ? team2 : undefined,
      helpers: mode === "local" ? helpers : undefined,
      // nicknames.blue = player 1, nicknames.red = player 2 / AI; App maps them to real sides.
      nicknames: { blue: clean(p1), red: mode === "local" ? clean(p2) : `AI (${mode})` },
    });
  };

  // "or press Enter": Enter anywhere starts (inputs handle their own Enter).
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "Enter" || t?.closest("input, button, [role=combobox], [role=listbox], [role=option]")) return;
      startRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const playButton = (className?: string) => (
    <Button size="lg" onClick={start} className={cn("h-14 gap-3 px-10 text-xl font-black tracking-wide", className)}>
      <Play className="size-5 fill-current" /> PLAY
    </Button>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col rounded-2xl border bg-card lg:h-[calc(100dvh-9.5rem)] lg:min-h-[560px] lg:overflow-hidden">
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1.15fr_1fr]">
        {/* hero */}
        <section className="relative flex min-h-[180px] flex-col justify-end overflow-hidden border-b p-6 sm:min-h-[240px] lg:border-r lg:border-b-0 lg:p-10">
          <SplashWall champions={props.heroChampions} />
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-black via-black/75 to-black/20" />
          <div className="relative grid gap-4">
            <h1 className="font-heading text-5xl leading-none font-black tracking-[0.06em] sm:text-7xl xl:text-8xl">
              DRAFT <span className="text-primary">VS</span>
            </h1>
            <p className="text-lg text-muted-foreground sm:text-xl">Out-draft the pros.</p>

            {showTeams && teamInfo ? (
              <div className="flex w-fit items-center gap-3 rounded-xl border border-border/60 bg-black/60 px-4 py-2 backdrop-blur-sm">
                <TeamLogo id={teamInfo.id} name={teamInfo.name} className="size-9" />
                <span className="font-semibold">{teamInfo.name}</span>
                <span className="text-sm font-black text-muted-foreground">VS</span>
                {team2Info ? (
                  <>
                    <TeamLogo id={team2Info.id} name={team2Info.name} className="size-9" />
                    <span className="font-semibold">{team2Info.name}</span>
                  </>
                ) : (
                  <>
                    <span className="grid size-9 place-items-center rounded-full border border-dashed border-red-side/70 text-lg font-black text-red-side">
                      ?
                    </span>
                    <span className="hidden text-sm text-muted-foreground sm:inline">random pro team</span>
                  </>
                )}
              </div>
            ) : source === "soloq" ? (
              <div className="w-fit rounded-xl border border-border/60 bg-black/60 px-4 py-2 text-sm backdrop-blur-sm">
                <b>Solo queue</b> <span className="text-muted-foreground">· {props.soloqInfo}</span>
              </div>
            ) : null}

            <div className="hidden items-center gap-4 lg:flex">
              {playButton()}
              <span className="text-sm text-muted-foreground">or press Enter</span>
            </div>
          </div>
        </section>

        {/* setup */}
        <section className="grid content-start gap-5 overflow-y-auto p-5 sm:p-6 lg:content-center lg:gap-7 lg:p-10">
          <Step n={1} label={mode === "local" ? "Names" : "Your name"}>
            <div className={cn("grid gap-2", mode === "local" && "sm:grid-cols-2")}>
              <Input
                id="p1"
                autoFocus
                placeholder={mode === "local" ? "Player 1" : "Summoner name"}
                aria-invalid={nameError && !clean(p1)}
                className="h-12 text-lg"
                value={p1}
                maxLength={16}
                onChange={(e) => {
                  setP1(e.target.value);
                  setNameError(false);
                }}
                onKeyDown={(e) => e.key === "Enter" && start()}
              />
              {mode === "local" && (
                <Input
                  id="p2"
                  placeholder="Player 2"
                  aria-invalid={nameError && !clean(p2)}
                  className="h-12 text-lg"
                  value={p2}
                  maxLength={16}
                  onChange={(e) => {
                    setP2(e.target.value);
                    setNameError(false);
                  }}
                  onKeyDown={(e) => e.key === "Enter" && start()}
                />
              )}
            </div>
            {nameError && <p className="text-sm text-bad">Enter {mode === "local" ? "both names" : "a name"} to play.</p>}
          </Step>

          <Step n={2} label="Opponent" tip="The AI always drafts its best. Difficulty sets how much help you get: every level starts with a scouting report; Easy shows everything during the draft, Hard shows nothing until the result.">
            <ToggleGroup
              type="single"
              variant="outline"
              value={mode}
              onValueChange={(v) => v && setMode(v as Mode)}
              className="grid w-full grid-cols-2 items-stretch gap-2 sm:grid-cols-4"
              spacing={2}
              aria-label="Opponent"
            >
              {MODES.map((m) => (
                <ToggleGroupItem
                  key={m.id}
                  value={m.id}
                  title={m.tip}
                  className={cn(TILE, "flex-col gap-1.5 py-3", m.id === "hard" && "data-[state=on]:border-bad data-[state=on]:bg-bad/15")}
                >
                  <m.icon className={cn("size-6!", m.id === "hard" && "text-bad")} />
                  <span className="font-semibold">{m.label}</span>
                  <span className="-mt-1 text-[0.65rem] text-muted-foreground uppercase">{m.sub}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {mode === "local" && (
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2">
                <span className="grid min-w-0 flex-1">
                  <span className="text-sm font-semibold">Draft helpers</span>
                  <span className="text-xs text-muted-foreground">
                    Ban suggestions and counter picks. Synergy picks and the live score always show.
                  </span>
                </span>
                <Switch checked={helpers} onChange={setHelpers} label="Draft helpers" />
              </label>
            )}
          </Step>

          <Step
            n={3}
            label="Mode"
            tip={
              <>
                Pro: {props.proInfo ?? "GRID pro matches"}
                {props.proDates ? ` (${props.proDates})` : ""}. Solo queue: {props.soloqInfo ?? "not set up on this machine"}.
              </>
            }
          >
            <ToggleGroup
              type="single"
              variant="outline"
              value={source}
              onValueChange={(v) => v && setSource(v as DataSource)}
              className="grid w-full grid-cols-1 items-stretch gap-2 sm:grid-cols-2"
              spacing={2}
              aria-label="Mode"
            >
              {SOURCES.map((s) => {
                const unavailable = s.id === "soloq" && !props.soloqInfo;
                return (
                  <ToggleGroupItem
                    key={s.id}
                    value={s.id}
                    disabled={unavailable}
                    title={unavailable ? "No solo queue data on this machine yet" : s.tip}
                    className={cn(TILE, "justify-start gap-3 px-4 py-3")}
                  >
                    <s.icon className="size-6! text-primary" />
                    <span className="grid text-left">
                      <span className="text-base font-semibold">{s.label}</span>
                      <span className="text-xs text-muted-foreground">{unavailable ? "Not set up" : s.sub}</span>
                    </span>
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
          </Step>

          <Step
            n={4}
            label={showTeams ? "Team and side" : "Side"}
            tip={
              showTeams
                ? `Scores use each team's own record: champions it wins with score higher. ${mode === "local" ? "Player 2 picks a team or leaves it on random." : "The AI plays a random pro team."} The side is Player 1's: blue picks first; red picks last.`
                : "Blue picks first; red picks last and can counter-pick."
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              {showTeams && (
                <div className={cn("grid min-w-0 flex-1 gap-2", friendTeams ? "basis-full grid-cols-2" : "sm:min-w-52")}>
                  <TeamSelect
                    label={friendTeams ? `${clean(p1) || "Player 1"}'s team` : "Your team"}
                    showLabel={friendTeams}
                    teams={props.teams}
                    value={team}
                    onChange={pickTeam}
                    taken={friendTeams && team2 !== RANDOM ? team2 : undefined}
                  />
                  {friendTeams && (
                    <TeamSelect
                      label={`${clean(p2) || "Player 2"}'s team`}
                      showLabel
                      teams={props.teams}
                      value={team2}
                      onChange={setTeam2}
                      taken={team}
                      random
                    />
                  )}
                </div>
              )}
              <ToggleGroup
                type="single"
                variant="outline"
                value={side}
                onValueChange={(v) => v && setSide(v as Side | "random")}
                spacing={0}
                aria-label="Side"
                className="h-11"
              >
                {SIDES.map((s) => (
                  <ToggleGroupItem
                    key={s.id}
                    value={s.id}
                    title={s.tip}
                    aria-label={s.tip}
                    className={cn(
                      "h-11 px-4 font-semibold data-[state=on]:bg-accent",
                      s.id === "blue" && "text-blue-side data-[state=on]:bg-blue-side/20",
                      s.id === "red" && "text-red-side data-[state=on]:bg-red-side/20",
                    )}
                  >
                    {s.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </Step>
        </section>
      </div>

      {/* leaderboard ticker */}
      <footer className="flex items-center gap-3 border-t bg-background/60 px-4 py-2.5">
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
          <Trophy className="size-4 text-primary" /> Today
          <span className="font-normal text-muted-foreground">· {source === "soloq" ? "Solo queue" : "Pro"}</span>
        </span>
        <div className="relative hidden min-w-0 flex-1 overflow-hidden sm:block [mask-image:linear-gradient(90deg,transparent,black_4%,black_96%,transparent)]">
          {top.length === 0 ? (
            <span className="text-sm text-muted-foreground">No drafts yet today. Be the first!</span>
          ) : (
            <div className={cn("flex w-max gap-8 text-sm motion-reduce:animate-none", top.length > 3 && "animate-marquee")}>
              {(top.length > 3 ? [...top, ...top] : top).map((e, i) => (
                <span key={i} className="flex items-center gap-2 whitespace-nowrap">
                  <b className={cn("tabular-nums", i % top.length === 0 ? "text-primary" : "text-muted-foreground")}>
                    #{(i % top.length) + 1}
                  </b>
                  {e.nickname}
                  <b className="tabular-nums">{e.score.toFixed(1)}</b>
                </span>
              ))}
            </div>
          )}
        </div>
        {props.onClash && (
          <Button variant="ghost" size="sm" className="ml-auto shrink-0 text-muted-foreground" onClick={props.onClash}>
            Clash scouting (beta)
          </Button>
        )}
        <Button variant="ghost" size="sm" className={cn("shrink-0", !props.onClash && "ml-auto")} onClick={props.onLeaderboard}>
          Leaderboard →
        </Button>
      </footer>

      {/* small screens: Play stays pinned to the bottom */}
      <div className="sticky bottom-0 z-20 border-t bg-card/95 p-3 backdrop-blur lg:hidden">{playButton("w-full")}</div>
    </div>
  );
}

/** Small on/off switch (a checkbox with switch semantics). */
function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className={cn("w-6 text-right text-xs font-semibold", props.checked ? "text-primary" : "text-muted-foreground")}>
        {props.checked ? "On" : "Off"}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        onClick={(e) => {
          e.preventDefault();
          props.onChange(!props.checked);
        }}
        className={cn(
          "relative h-6 w-11 rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          props.checked ? "border-primary bg-primary" : "border-border bg-muted",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow transition-transform",
            props.checked && "translate-x-5",
          )}
        />
      </button>
    </span>
  );
}

const RANDOM = "random";

/** A pro team picker. `taken` (the other player's team) is greyed out; `random` adds a "Random team" option. */
function TeamSelect(props: {
  label: string;
  showLabel: boolean;
  teams: TeamInfo[];
  value?: string;
  onChange: (id: string) => void;
  taken?: string;
  random?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      {props.showLabel && <span className="truncate text-xs text-muted-foreground">{props.label}</span>}
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger aria-label={props.label} className="h-11 w-full min-w-0">
          <SelectValue placeholder="Pick a team" />
        </SelectTrigger>
        <SelectContent>
          {props.random && (
            <SelectItem value={RANDOM}>
              <span className="grid size-5 place-items-center rounded-full border border-dashed text-xs font-black">?</span>
              Random team
            </SelectItem>
          )}
          {props.teams.map((t) => (
            <SelectItem key={t.id} value={t.id} disabled={t.id === props.taken}>
              <TeamLogo id={t.id} name={t.name} className="size-5" />
              {t.name}
              {t.id === props.taken && <span className="text-xs text-muted-foreground">(other player)</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
