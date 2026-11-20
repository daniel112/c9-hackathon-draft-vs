import { useState } from "react";
import { Trophy } from "lucide-react";
import type { Side, TeamInfo } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "easy", label: "vs AI · Easy", hint: "Picks like a casual fan" },
  { id: "normal", label: "vs AI · Normal", hint: "Drafts for its own strength" },
  { id: "hard", label: "vs AI · Hard", hint: "Counters you and bans your best picks" },
  { id: "local", label: "vs Friend", hint: "Two players, one screen" },
];

const SOURCES: { id: DataSource; label: string; hint: string }[] = [
  { id: "pro", label: "Pro draft", hint: "Pro matches from LCK, LEC, LTA and LCS. The pro meta, comfort and flex picks." },
  { id: "soloq", label: "Solo queue draft", hint: "Ranked Solo/Duo games from Diamond+ players. What wins in high-elo ranked." },
];

const SIDES: { id: Side | "random"; label: string; hint: string }[] = [
  { id: "random", label: "Random", hint: "Coin flip" },
  { id: "blue", label: "Blue side", hint: "First pick" },
  { id: "red", label: "Red side", hint: "Last pick, counter-pick" },
];

const OPTION =
  "h-auto flex-col items-start justify-start gap-1 rounded-lg! p-3 text-left whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-accent";
/** Option grids: stretch every box to the row's height (the toggle group centres items by default). */
const OPTION_GRID = "grid w-full items-stretch gap-2";

const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 16);

export function Start(props: {
  initial?: StartChoice;
  /** short description of the solo queue data, or undefined if none is available */
  soloqInfo?: string;
  /** short description of the pro data, e.g. "1,720 games · 2025–2026 seasons" */
  proInfo?: string;
  /** exact date range of the pro data (tooltip) */
  proDates?: string;
  /** pro teams to play as, and the default (Cloud9) */
  teams: TeamInfo[];
  defaultTeam?: string;
  onStart: (c: StartChoice) => void;
  onLeaderboard: () => void;
}) {
  const [p1, setP1] = useState(props.initial?.nicknames.blue ?? "");
  const [p2, setP2] = useState(props.initial?.nicknames.red ?? "");
  const [mode, setMode] = useState<Mode>(props.initial?.mode ?? "normal");
  const [source, setSource] = useState<DataSource>(props.initial?.source === "soloq" && props.soloqInfo ? "soloq" : "pro");
  const [side, setSide] = useState<Side | "random">(props.initial?.side ?? "random");
  const [team, setTeam] = useState<string | undefined>(props.initial?.team ?? props.defaultTeam);
  const teamName = props.teams.find((t) => t.id === team)?.name;
  const top = useLeaderboard(5, "today", source);

  const ok = clean(p1).length > 0 && (mode !== "local" || clean(p2).length > 0);
  const start = () =>
    ok &&
    props.onStart({
      mode,
      source,
      side,
      team,
      // nicknames.blue = player 1, nicknames.red = player 2 / AI; App maps them to real sides.
      nicknames: { blue: clean(p1), red: mode === "local" ? clean(p2) : `AI (${mode})` },
    });

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6 pt-[4vh]">
      <header className="grid gap-2 text-center">
        <h1 className="font-heading text-6xl font-black tracking-[0.08em] sm:text-8xl">
          DRAFT <span className="text-primary">VS</span>
        </h1>
        <p className="text-muted-foreground">Draft with real League win rates. Best draft wins.</p>
      </header>

      <Card>
        <CardContent className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="p1">Your name</Label>
            <Input
              id="p1"
              autoFocus
              className="h-11 text-base"
              value={p1}
              maxLength={16}
              onChange={(e) => setP1(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && start()}
            />
          </div>
          {mode === "local" && (
            <div className="grid gap-2">
              <Label htmlFor="p2">Player 2</Label>
              <Input
                id="p2"
                className="h-11 text-base"
                value={p2}
                maxLength={16}
                onChange={(e) => setP2(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && start()}
              />
            </div>
          )}

          <ToggleGroup
            type="single"
            variant="outline"
            value={mode}
            onValueChange={(v) => v && setMode(v as Mode)}
            className={cn(OPTION_GRID, "grid-cols-2 sm:grid-cols-4")}
            spacing={2}
            aria-label="Opponent"
          >
            {MODES.map((m) => (
              <ToggleGroupItem key={m.id} value={m.id} className={OPTION}>
                <span className="font-semibold">{m.label}</span>
                <span className="text-xs font-normal text-muted-foreground">{m.hint}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <div className="grid gap-2">
            <Label>Draft data</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              value={source}
              onValueChange={(v) => v && setSource(v as DataSource)}
              className={cn(OPTION_GRID, "grid-cols-1 sm:grid-cols-2")}
              spacing={2}
              aria-label="Draft data"
            >
              {SOURCES.map((s) => {
                const unavailable = s.id === "soloq" && !props.soloqInfo;
                return (
                  <ToggleGroupItem key={s.id} value={s.id} disabled={unavailable} className={OPTION}>
                    <span className="font-semibold">{s.label}</span>
                    <span className="text-xs font-normal text-muted-foreground">{s.hint}</span>
                    {s.id === "pro" && props.proInfo && (
                      <span className="text-[0.7rem] font-normal text-muted-foreground/70" title={props.proDates}>
                        {props.proInfo}
                      </span>
                    )}
                    {s.id === "soloq" && (
                      <span className={cn("text-[0.7rem] font-normal", unavailable ? "text-bad" : "text-muted-foreground/70")}>
                        {props.soloqInfo ?? "No solo queue data on this machine yet"}
                      </span>
                    )}
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
          </div>

          {source === "pro" && props.teams.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="team">{mode === "local" ? "Player 1 team" : "Your team"}</Label>
              <div className="flex flex-wrap items-center gap-3">
                <Select value={team} onValueChange={setTeam}>
                  <SelectTrigger id="team" className="h-11 min-w-56">
                    <SelectValue placeholder="Pick a team" />
                  </SelectTrigger>
                  <SelectContent>
                    {props.teams.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        <TeamLogo id={t.id} name={t.name} className="size-5" />
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-sm text-muted-foreground">vs a random pro team</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Scores use {teamName ?? "your team"}'s own record: champions it wins with score higher, and so do champions it
                beats. {mode === "local" ? "Player 2" : "The AI"} plays as the other team and favours its picks.
              </p>
            </div>
          )}

          <div className="grid gap-2">
            <Label>{mode === "local" ? "Player 1 side" : "Your side"}</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              value={side}
              onValueChange={(v) => v && setSide(v as Side | "random")}
              className={cn(OPTION_GRID, "grid-cols-3")}
              spacing={2}
              aria-label="Side"
            >
              {SIDES.map((s) => (
                <ToggleGroupItem
                  key={s.id}
                  value={s.id}
                  className={cn(OPTION, s.id === "blue" && "text-blue-side", s.id === "red" && "text-red-side")}
                >
                  <span className="font-semibold">{s.label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{s.hint}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <Button size="lg" className="h-12 text-lg font-bold" disabled={!ok} onClick={start}>
            Start draft
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trophy className="size-4 text-primary" /> Today's top drafts
            <span className="text-sm font-normal text-muted-foreground">· {source === "soloq" ? "Solo queue" : "Pro"}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {top.length === 0 ? (
            <p className="text-muted-foreground">No drafts yet. Be the first!</p>
          ) : (
            <ol className="grid gap-1">
              {top.map((e, i) => (
                <li key={e.id} className="flex items-center justify-between rounded-md px-2 py-1.5 odd:bg-muted/50">
                  <span>
                    <span className="mr-3 inline-block w-4 text-muted-foreground tabular-nums">{i + 1}</span>
                    {e.nickname}
                  </span>
                  <b className="tabular-nums">{e.score.toFixed(1)}</b>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
        <CardFooter>
          <Button variant="link" className="px-0" onClick={props.onLeaderboard}>
            Full leaderboard →
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
