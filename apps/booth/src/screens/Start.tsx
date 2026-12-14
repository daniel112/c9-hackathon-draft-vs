import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Trophy } from "lucide-react";
import type { ChampId, Side, TeamInfo } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import type { Mode } from "../App";
import { HELP_LEVEL_LABEL, useLeaderboard } from "../lib/leaderboard";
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

/** Three help levels and Friend, one choice. The AI drafts at full strength on every level. */
const OPPONENTS: { id: Mode; label: string; sub: string; clock: string }[] = [
  // Ids are stored in leaderboard rows; the names players see are Normal, Hard and Pro (HELP_LEVEL_LABEL).
  { id: "easy", label: HELP_LEVEL_LABEL.easy, sub: "Full help", clock: "No clock" },
  { id: "normal", label: HELP_LEVEL_LABEL.normal, sub: "Some help", clock: "45 s turns" },
  { id: "hard", label: HELP_LEVEL_LABEL.hard, sub: "No help", clock: "30 s turns" },
  { id: "local", label: "Friend", sub: "Two players", clock: "30 s turns" },
];

const SOURCES: { id: DataSource; label: string; sub: string }[] = [
  { id: "pro", label: "Pro draft", sub: "LCK · LEC · LTA · LCS" },
  { id: "soloq", label: "Solo queue", sub: "Diamond+ ranked" },
];

const SIDES: { id: Side | "random"; label: string; long: string }[] = [
  { id: "random", label: "Random", long: "Random side" },
  { id: "blue", label: "Blue", long: "Blue side" },
  { id: "red", label: "Red", long: "Red side" },
];

const RANDOM = "random";
const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 16);
const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-ring/60";
/** Square choice tile: white when selected (the selection state). */
const TILE = cn(
  "h-auto rounded-none! border border-white/20 bg-transparent text-muted-foreground hover:bg-white/5 hover:text-foreground",
  "data-[state=on]:border-selection data-[state=on]:bg-selection data-[state=on]:text-black",
  FOCUS,
);

export function Start(props: {
  initial?: StartChoice;
  /** short description of the solo queue data, or undefined if none is available */
  soloqInfo?: string;
  /** short description of the pro data, e.g. "2025 & 2026 seasons · 1,720 games" */
  proInfo?: string;
  /** exact date range of the pro data */
  proDates?: string;
  /** pro teams to play as, and the default (Cloud9) */
  teams: TeamInfo[];
  defaultTeam?: string;
  /** champions for the background art (most played first) */
  heroChampions: ChampId[];
  onStart: (c: StartChoice) => void;
  onLeaderboard: () => void;
}) {
  const [p1, setP1] = useState(props.initial?.nicknames.blue ?? "");
  const [p2, setP2] = useState(props.initial?.mode === "local" ? props.initial.nicknames.red : "");
  // Default: the "easy" id, shown as Normal (full help, no clock), so a first-timer starts with every hint.
  const [mode, setMode] = useState<Mode>(props.initial?.mode ?? "easy");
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsId = useId();
  const settingsRef = useRef<HTMLDivElement>(null);
  // Opening the row inside the scrolling column: bring the whole panel into view.
  useEffect(() => {
    if (settingsOpen) settingsRef.current?.scrollIntoView({ block: "nearest" });
  }, [settingsOpen]);
  const p1Ref = useRef<HTMLInputElement>(null);
  const p2Ref = useRef<HTMLInputElement>(null);

  const friend = mode === "local";
  const showTeams = source === "pro" && props.teams.length > 0;
  const teamInfo = showTeams ? props.teams.find((t) => t.id === team) : undefined;
  const team2Info = showTeams && friend ? props.teams.find((t) => t.id === team2) : undefined;
  const top = useLeaderboard(5, "today", source);
  const sourceLabel = SOURCES.find((s) => s.id === source)!.label;
  const sideLabel = SIDES.find((s) => s.id === side)!.long;

  const missing1 = !clean(p1);
  const missing2 = friend && !clean(p2);
  const start = () => {
    if (missing1 || missing2) {
      setNameError(true);
      (missing1 ? p1Ref : p2Ref).current?.focus();
      return;
    }
    props.onStart({
      mode,
      source,
      side,
      team,
      team2: friend && team2 !== RANDOM ? team2 : undefined,
      helpers: friend ? helpers : undefined,
      // nicknames.blue = player 1, nicknames.red = player 2 / AI; App maps them to real sides.
      nicknames: { blue: clean(p1), red: friend ? clean(p2) : `AI (${HELP_LEVEL_LABEL[mode]})` },
    });
  };

  // Enter anywhere starts (inputs, buttons and menus handle their own Enter).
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

  /** "You draft as Cloud9 against a random pro team." */
  const matchupLine = () => {
    if (source === "soloq") return `Solo queue: ${props.soloqInfo ?? "Diamond+ ranked games"}. ${friend ? "Player 1 takes the side shown above." : "The AI drafts the other side."}`;
    if (!teamInfo) return "You draft against a random pro team.";
    if (!friend) return `You draft as ${teamInfo.name} against a random pro team.`;
    const n1 = clean(p1) || "Player 1";
    const n2 = clean(p2) || "Player 2";
    return `${n1} drafts as ${teamInfo.name}; ${n2} drafts as ${team2Info ? team2Info.name : "a random pro team"}.`;
  };

  const playButton = (className?: string) => (
    <Button
      size="action"
      onClick={start}
      className={cn("h-16 text-4xl font-extrabold text-black italic hover:bg-primary hover:brightness-110 lg:h-20 lg:text-5xl", className)}
    >
      Play
    </Button>
  );

  const nameField = (which: 1 | 2) => {
    const value = which === 1 ? p1 : p2;
    const missing = which === 1 ? missing1 : missing2;
    const label = friend ? `Player ${which} name` : "Your name";
    return (
      <input
        ref={which === 1 ? p1Ref : p2Ref}
        id={`p${which}`}
        autoFocus={which === 1}
        aria-label={label}
        aria-invalid={nameError && missing}
        maxLength={16}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={nameError && missing ? "Enter a name" : friend ? `Player ${which}` : "Your name"}
        onChange={(e) => {
          (which === 1 ? setP1 : setP2)(e.target.value);
          setNameError(false);
        }}
        onKeyDown={(e) => e.key === "Enter" && start()}
        className={cn(
          "h-14 w-full min-w-0 border border-white/30 bg-transparent px-4 text-xl font-semibold placeholder:text-muted-foreground focus:border-selection",
          "aria-invalid:border-bad aria-invalid:placeholder:text-bad",
          FOCUS,
        )}
      />
    );
  };

  return (
    <div className="mx-auto grid w-full max-w-[1400px] border bg-black lg:h-[calc(100dvh-9.5rem)] lg:min-h-[560px] lg:grid-cols-[5fr_7fr] lg:overflow-hidden">
      {/* setup */}
      <section className="flex min-h-0 flex-col [scrollbar-color:rgb(255_255_255/0.25)_transparent] [scrollbar-width:thin] lg:overflow-y-auto lg:border-r">
        <div className="relative flex h-36 shrink-0 items-end overflow-hidden px-6 pb-4 sm:h-44 lg:h-40 lg:px-8">
          <div aria-hidden className="absolute inset-0 grid grid-cols-3">
            {props.heroChampions.slice(0, 3).map((c) => (
              <img
                key={c}
                src={`/icons/splash/${c}.jpg`}
                alt=""
                draggable={false}
                className="size-full object-cover object-[center_25%] opacity-50 grayscale"
              />
            ))}
          </div>
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-black to-transparent" />
          <h1 className="relative font-display text-7xl leading-[0.8] font-extrabold uppercase italic sm:text-8xl">
            Draft<span className="text-primary">/VS</span>
          </h1>
        </div>

        <div className="grid flex-1 content-center gap-4 p-6 lg:px-8 lg:py-6">
          <p className="font-display text-2xl font-bold tracking-wide uppercase lg:text-3xl">Out-draft the pros.</p>

          <div className="grid gap-2">
            <div className={cn("grid gap-3", friend && "grid-cols-2")}>
              {nameField(1)}
              {friend && nameField(2)}
            </div>
            {nameError && (missing1 || missing2) && (
              <p role="alert" className="text-sm text-bad">
                Enter {friend ? "both names" : "your name"} to play.
              </p>
            )}
          </div>

          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(v) => {
              if (!v) return;
              setMode(v as Mode);
              setNameError(false);
            }}
            spacing={0}
            aria-label="Opponent and help level"
            className="grid w-full grid-cols-2 sm:grid-cols-4"
          >
            {OPPONENTS.map((o) => (
              <ToggleGroupItem key={o.id} value={o.id} className={cn(TILE, "grid justify-items-start gap-0.5 px-4 py-2.5 text-left")}>
                <span className="font-display text-2xl leading-none font-bold uppercase">{o.label}</span>
                <span className="text-sm">{o.sub}</span>
                <span className="text-sm opacity-70">{o.clock}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {friend && (
            <label className="flex cursor-pointer items-center gap-3 border border-white/20 px-4 py-2.5">
              <span className="grid min-w-0 flex-1">
                <span className="font-semibold">Draft helpers</span>
                <span className="text-sm text-muted-foreground">Ban suggestions and counter picks for both players.</span>
              </span>
              <Switch checked={helpers} onChange={setHelpers} label="Draft helpers" />
            </label>
          )}

          <div className="hidden items-stretch gap-4 lg:grid">{playButton()}</div>
          <p className="text-base text-muted-foreground">
            {matchupLine()} <span className="hidden lg:inline">Press Enter to play.</span>
          </p>

          {/* team, side and data source: one compact row that expands in place */}
          <div ref={settingsRef} className="border border-white/20">
            <button
              type="button"
              aria-expanded={settingsOpen}
              aria-controls={settingsId}
              onClick={() => setSettingsOpen((o) => !o)}
              className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/5", FOCUS)}
            >
              {teamInfo && <TeamLogo id={teamInfo.id} name={teamInfo.name} className="size-6" />}
              <span className="min-w-0 flex-1 truncate">
                {[teamInfo?.name, sideLabel, sourceLabel].filter(Boolean).join(" · ")}
              </span>
              <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-muted-foreground">
                {settingsOpen ? "Done" : "Change"}
                <ChevronDown className={cn("size-4 transition-transform motion-reduce:transition-none", settingsOpen && "rotate-180")} />
              </span>
            </button>
            {settingsOpen && (
              <div id={settingsId} className="grid gap-4 border-t border-white/20 p-4">
                <Field label="Data source">
                  <ToggleGroup
                    type="single"
                    value={source}
                    onValueChange={(v) => v && setSource(v as DataSource)}
                    spacing={0}
                    aria-label="Data source"
                    className="grid w-full grid-cols-2"
                  >
                    {SOURCES.map((s) => {
                      const unavailable = s.id === "soloq" && !props.soloqInfo;
                      return (
                        <ToggleGroupItem
                          key={s.id}
                          value={s.id}
                          disabled={unavailable}
                          className={cn(TILE, "grid justify-items-start gap-0.5 px-3 py-2 text-left")}
                        >
                          <span className="font-semibold">{s.label}</span>
                          <span className="text-sm">{unavailable ? "Not set up on this machine" : s.sub}</span>
                        </ToggleGroupItem>
                      );
                    })}
                  </ToggleGroup>
                </Field>
                {showTeams && (
                  <div className={cn("grid gap-3", friend && "grid-cols-2")}>
                    <TeamSelect
                      label={friend ? `${clean(p1) || "Player 1"}'s team` : "Your team"}
                      teams={props.teams}
                      value={team}
                      onChange={pickTeam}
                      taken={friend && team2 !== RANDOM ? team2 : undefined}
                    />
                    {friend && (
                      <TeamSelect
                        label={`${clean(p2) || "Player 2"}'s team`}
                        teams={props.teams}
                        value={team2}
                        onChange={setTeam2}
                        taken={team}
                        random
                      />
                    )}
                  </div>
                )}
                <Field label={friend ? `Side (${clean(p1) || "Player 1"})` : "Side"}>
                  <ToggleGroup
                    type="single"
                    value={side}
                    onValueChange={(v) => v && setSide(v as Side | "random")}
                    spacing={0}
                    aria-label="Side"
                    className="grid w-full grid-cols-3"
                  >
                    {SIDES.map((s) => (
                      <ToggleGroupItem key={s.id} value={s.id} aria-label={s.long} className={cn(TILE, "h-10 font-semibold")}>
                        {s.id !== "random" && (
                          <span aria-hidden className={cn("size-2.5", s.id === "blue" ? "bg-blue-side" : "bg-red-side")} />
                        )}
                        {s.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <p className="text-sm text-muted-foreground">Blue picks first. Red picks last and can counter-pick.</p>
                </Field>
                {source === "pro" && props.proInfo && (
                  <p className="text-sm text-muted-foreground">
                    Pro draft: {props.proInfo}
                    {props.proDates ? ` (${props.proDates})` : ""}.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* today's board */}
      <section className="flex min-h-0 flex-col border-t p-6 lg:border-t-0 lg:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="section-heading flex items-center gap-2 text-2xl!">
            <Trophy className="size-5 text-primary" /> Today's top 5 · {sourceLabel}
          </h2>
          <p className="font-display text-2xl font-bold uppercase">
            {top[0] ? (
              <>
                Beat <span className="text-primary">{top[0].score.toFixed(1)}</span> to take the top spot
              </>
            ) : (
              <>
                No drafts yet today. <span className="text-primary">Set the score to beat.</span>
              </>
            )}
          </p>
        </div>
        <ol className="mt-4 grid flex-1 auto-rows-[minmax(3.5rem,1fr)]">
          {Array.from({ length: 5 }, (_, i) => top[i]).map((e, i) => (
            <li key={i} className="flex items-center gap-4 border-t border-white/15 font-display font-bold sm:gap-6">
              <span className={cn("w-10 text-5xl tabular-nums sm:w-14 lg:text-6xl", i === 0 ? "text-primary" : "text-white/30")}>{i + 1}</span>
              <span className={cn("min-w-0 flex-1 truncate text-3xl lg:text-4xl", !e && "text-white/25")}>{e?.nickname ?? "Open"}</span>
              <span className="text-5xl tabular-nums lg:text-6xl">{e ? e.score.toFixed(1) : ""}</span>
            </li>
          ))}
        </ol>
        <div className="flex justify-end border-t border-white/15 pt-3">
          <Button variant="ghost" size="action" className="h-10 px-3 text-lg" onClick={props.onLeaderboard}>
            Full leaderboard →
          </Button>
        </div>
      </section>

      {/* small screens: Play stays pinned to the bottom */}
      <div className="sticky bottom-0 z-20 border-t bg-black/95 p-3 backdrop-blur lg:hidden">{playButton("w-full")}</div>
    </div>
  );
}

function Field(props: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-semibold text-muted-foreground">{props.label}</span>
      {props.children}
    </div>
  );
}

/** Small on/off switch (a checkbox with switch semantics). */
function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className={cn("w-7 text-right text-sm font-semibold", props.checked ? "text-foreground" : "text-muted-foreground")}>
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
          "relative h-6 w-11 rounded-full border transition-colors motion-reduce:transition-none",
          props.checked ? "border-primary bg-primary" : "border-border bg-muted",
          FOCUS,
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none",
            props.checked && "translate-x-5",
          )}
        />
      </button>
    </span>
  );
}

/** A pro team picker. `taken` (the other player's team) is greyed out; `random` adds a "Random team" option. */
function TeamSelect(props: {
  label: string;
  teams: TeamInfo[];
  value?: string;
  onChange: (id: string) => void;
  taken?: string;
  random?: boolean;
}) {
  return (
    <Field label={props.label}>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger aria-label={props.label} className="h-10! w-full min-w-0 rounded-none text-base">
          <SelectValue placeholder="Pick a team" />
        </SelectTrigger>
        <SelectContent>
          {props.random && (
            <SelectItem value={RANDOM}>
              <span className="grid size-5 place-items-center rounded-full border border-dashed text-sm font-black">?</span>
              Random team
            </SelectItem>
          )}
          {props.teams.map((t) => (
            <SelectItem key={t.id} value={t.id} disabled={t.id === props.taken}>
              <TeamLogo id={t.id} name={t.name} className="size-5" />
              {t.name}
              {t.id === props.taken && <span className="text-sm text-muted-foreground">(other player)</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
