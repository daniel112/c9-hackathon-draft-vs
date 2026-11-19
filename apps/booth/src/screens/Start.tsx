import { useState } from "react";
import { Trophy } from "lucide-react";
import type { Side } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Mode } from "../App";
import { useLeaderboard } from "../lib/leaderboard";

export interface StartChoice {
  mode: Mode;
  nicknames: Record<Side, string>;
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "easy", label: "vs AI · Easy", hint: "Picks like a casual pro fan" },
  { id: "normal", label: "vs AI · Normal", hint: "Drafts for its own strength" },
  { id: "hard", label: "vs AI · Hard", hint: "Counters you and bans your best picks" },
  { id: "local", label: "vs Friend", hint: "Two players, one screen" },
];

const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 16);

export function Start(props: { initial?: StartChoice; onStart: (c: StartChoice) => void; onLeaderboard: () => void }) {
  const [p1, setP1] = useState(props.initial?.nicknames.blue ?? "");
  const [p2, setP2] = useState(props.initial?.nicknames.red ?? "");
  const [mode, setMode] = useState<Mode>(props.initial?.mode ?? "normal");
  const top = useLeaderboard(5, "today");

  const ok = clean(p1).length > 0 && (mode !== "local" || clean(p2).length > 0);
  const start = () =>
    ok &&
    props.onStart({
      mode,
      // nicknames.blue = player 1, nicknames.red = player 2 / AI; App maps them to real sides.
      nicknames: { blue: clean(p1), red: mode === "local" ? clean(p2) : `AI (${mode})` },
    });

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6 pt-[5vh]">
      <header className="grid gap-2 text-center">
        <h1 className="font-heading text-6xl font-black tracking-[0.08em] sm:text-8xl">
          DRAFT <span className="text-primary">VS</span>
        </h1>
        <p className="text-muted-foreground">Draft like the pros. Real win rates from pro League matches. Best draft wins.</p>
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
            className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4"
            spacing={2}
          >
            {MODES.map((m) => (
              <ToggleGroupItem
                key={m.id}
                value={m.id}
                className="h-auto flex-col items-start gap-1 rounded-lg! p-3 text-left whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-accent"
              >
                <span className="font-semibold">{m.label}</span>
                <span className="text-xs font-normal text-muted-foreground">{m.hint}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Button size="lg" className="h-12 text-lg font-bold" disabled={!ok} onClick={start}>
            Start draft
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trophy className="size-4 text-primary" /> Today's top drafts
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
