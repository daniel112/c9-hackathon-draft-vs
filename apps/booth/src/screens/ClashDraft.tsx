/**
 * TEMPORARY (Clash mode): enter a real Clash draft as it happens and get live advice.
 * Click a champion to record the current ban or pick (Undo fixes mistakes). The advice panel
 * uses both teams' scouted pools plus synergy with your picks and matchups against theirs.
 */
import { useMemo, useState } from "react";
import { Ban, RotateCcw, Search, Sparkles, Star, Undo2, Eye } from "lucide-react";
import {
  answersTo,
  bestPartners,
  currentStep,
  isDraftDone,
  newDraft,
  pickChampion,
  scoreDraft,
  type ChampId,
  type DraftState,
  type Side,
  type StatsIndex,
} from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { LaneIcon } from "../components/LaneIcon";
import { banAdvice, pickAdvice, predictEnemy, type Advice, type PoolPlayer } from "../lib/clashAdvice";
import { BanRow, PickStrip, sideText } from "./Draft";

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");

function phaseOf(d: DraftState) {
  const i = d.step;
  if (isDraftDone(d)) return "Draft complete";
  return i < 6 ? "Ban phase 1" : i < 12 ? "Pick phase 1" : i < 16 ? "Ban phase 2" : "Pick phase 2";
}

function AdviceRow(props: { a: Advice; idx: StatsIndex; onPick: (c: ChampId) => void; tone: "good" | "bad" | "neutral"; rank?: number }) {
  const { a, idx } = props;
  return (
    <button
      onClick={() => props.onPick(a.champ)}
      className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent"
      title="Click to record this champion for the current turn"
    >
      <ChampionIcon id={a.champ} name={idx.name(a.champ)} className="size-9" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-semibold">
          {props.rank !== undefined && <span className={cn("text-xs", props.tone === "bad" ? "text-bad" : "text-primary")}>#{props.rank}</span>}
          {idx.name(a.champ)}
          {a.role && <LaneIcon lane={a.role} className="size-3.5" />}
        </span>
        <span className="block text-xs text-muted-foreground">{a.reasons.filter(Boolean).join(" · ")}</span>
      </span>
    </button>
  );
}

export function ClashDraft(props: { idx: StatsIndex; mine: PoolPlayer[]; enemy: PoolPlayer[] }) {
  const { idx } = props;
  const patch = idx.patch;
  const [ourSide, setOurSide] = useState<Side>("blue");
  const [history, setHistory] = useState<DraftState[]>([]);
  const [draft, setDraft] = useState<DraftState>(() => newDraft(patch, "blue"));
  const [query, setQuery] = useState("");
  const step = currentStep(draft);
  const ours = step?.side === ourSide;
  const live = scoreDraft(idx, draft);

  const record = (c: ChampId) => {
    if (!step || draft.taken.includes(c)) return;
    setHistory((h) => [...h, draft]);
    setDraft(pickChampion(idx, draft, c));
    setQuery("");
  };
  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setDraft(prev);
    setHistory((h) => h.slice(0, -1));
  };
  const reset = () => {
    setHistory([]);
    setDraft(newDraft(patch, ourSide));
  };

  const poolOf = (players: PoolPlayer[]) => new Set(players.flatMap((p) => p.champs.map((c) => c.champ)));
  const ourPool = useMemo(() => poolOf(props.mine), [props.mine]);
  const theirPool = useMemo(() => poolOf(props.enemy), [props.enemy]);
  const champions = useMemo(
    () =>
      idx.stats.champions
        .map((c) => c.id)
        .sort((a, b) => idx.name(a).localeCompare(idx.name(b)))
        .filter((c) => idx.name(c).toLowerCase().includes(query.toLowerCase())),
    [idx, query],
  );

  const advice = useMemo(() => {
    if (!step) return null;
    if (ours && step.type === "ban") return { kind: "ban" as const, list: banAdvice(idx, draft, ourSide, props.enemy) };
    if (ours) return { kind: "pick" as const, groups: pickAdvice(idx, draft, ourSide, props.mine) };
    return { kind: "enemy" as const, list: predictEnemy(idx, draft, ourSide, step.type, props.mine, props.enemy) };
  }, [idx, draft, step, ours, ourSide, props.mine, props.enemy]);
  const partners = useMemo(() => bestPartners(idx, draft, ourSide, 4), [idx, draft, ourSide]);
  const answers = useMemo(() => answersTo(idx, draft, ourSide, 2, 3), [idx, draft, ourSide]);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2 text-2xl">
          <Eye className="size-5 text-primary" /> Live draft
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">We're on</span>
          <ToggleGroup type="single" variant="outline" value={ourSide} onValueChange={(v) => v && setOurSide(v as Side)} spacing={0}>
            <ToggleGroupItem value="blue" className="px-3 text-blue-side data-[state=on]:bg-blue-side/20">
              Blue
            </ToggleGroupItem>
            <ToggleGroupItem value="red" className="px-3 text-red-side data-[state=on]:bg-red-side/20">
              Red
            </ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="sm" onClick={undo} disabled={!history.length}>
            <Undo2 data-icon="inline-start" /> Undo
          </Button>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw data-icon="inline-start" /> Reset
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          Enter the real draft as it happens: click the champion each team bans or picks, in order.{" "}
          {step ? (
            <>
              Now:{" "}
              <b className={sideText(step.side)}>
                {step.side === ourSide ? "your" : "their"} {step.type}
              </b>
              .
            </>
          ) : (
            "Draft complete."
          )}
        </p>

        <BanRow draft={draft} idx={idx} banningSide={step?.type === "ban" ? step.side : undefined} />
        <PickStrip
          draft={draft}
          idx={idx}
          showLanes={!step}
          pickingSide={step?.type === "pick" ? step.side : undefined}
          tradable={{ blue: false, red: false }}
          onSlot={() => {}}
          scores={{ blue: live.blue.total, red: live.red.total }}
          phase={phaseOf(draft)}
          timer={step ? { left: 30, total: 30, side: step.side, note: `${step.side === ourSide ? "your" : "their"} ${step.type}`, thinking: true } : undefined}
        />

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          {/* champion picker */}
          <div className="grid content-start gap-2 rounded-lg border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-10 pl-9" placeholder="Find the champion they just locked in…" value={query} onChange={(e) => setQuery(e.target.value)} disabled={!step} />
            </div>
            <div className="flex gap-3 text-xs text-muted-foreground">
              <span>
                <Star className="inline size-3 fill-current text-blue-side" /> in your pools
              </span>
              <span>
                <Star className="inline size-3 fill-current text-red-side" /> in their pools
              </span>
            </div>
            <ScrollArea className="h-[340px] pr-2">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
                {champions.map((c) => {
                  const taken = draft.taken.includes(c);
                  return (
                    <button
                      key={c}
                      disabled={taken || !step}
                      onClick={() => record(c)}
                      title={idx.name(c)}
                      className={cn(
                        "relative grid justify-items-center gap-0.5 rounded-md border bg-background p-1 text-center",
                        "enabled:hover:border-primary enabled:hover:bg-accent disabled:cursor-default",
                        taken && "opacity-25 grayscale",
                      )}
                    >
                      <ChampionIcon id={c} name={idx.name(c)} className="size-10" />
                      <span className="w-full truncate text-[0.6rem]">{idx.name(c)}</span>
                      {ourPool.has(c) && <Star className="absolute top-0.5 left-0.5 size-2.5 fill-current text-blue-side" />}
                      {theirPool.has(c) && <Star className="absolute top-0.5 right-0.5 size-2.5 fill-current text-red-side" />}
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          </div>

          {/* advice */}
          <div className="grid content-start gap-4 rounded-lg border p-3">
            {advice?.kind === "ban" && (
              <section className="grid gap-1">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-bad">
                  <Ban className="size-4" /> Ban one of these
                </h3>
                {advice.list.length === 0 && <p className="text-sm text-muted-foreground">No clear threats left in their pools.</p>}
                {advice.list.map((a, i) => (
                  <AdviceRow key={a.champ} a={a} idx={idx} onPick={record} tone="bad" rank={i + 1} />
                ))}
              </section>
            )}
            {advice?.kind === "pick" && (
              <section className="grid gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                  <Sparkles className="size-4" /> Pick for…
                </h3>
                {advice.groups.length === 0 && <p className="text-sm text-muted-foreground">All your players' roles are filled.</p>}
                {advice.groups.map((g) => (
                  <div key={g.player.riotId} className="grid gap-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      {g.player.role && <LaneIcon lane={g.player.role} className="size-4" />}
                      {g.player.riotId}
                    </div>
                    {g.options.map((a, i) => (
                      <AdviceRow key={a.champ} a={a} idx={idx} onPick={record} tone="good" rank={i + 1} />
                    ))}
                  </div>
                ))}
              </section>
            )}
            {advice?.kind === "enemy" && step && (
              <section className="grid gap-1">
                <h3 className={cn("text-sm font-semibold", sideText(step.side))}>
                  Their {step.type}: enter what they choose
                </h3>
                <p className="text-xs text-muted-foreground">
                  {step.type === "ban" ? "Likely bans (your players' best champions):" : "Likely picks from their pools:"}
                </p>
                {advice.list.map((a) => (
                  <AdviceRow key={a.champ} a={a} idx={idx} onPick={record} tone="neutral" />
                ))}
              </section>
            )}
            {!step && (
              <section className="grid gap-1 text-sm">
                <h3 className="font-semibold">Draft complete</h3>
                <p className="text-muted-foreground">
                  Draft score{" "}
                  <b className={sideText(ourSide)}>{live[ourSide].total.toFixed(1)}</b> (you) vs{" "}
                  <b className={sideText(other(ourSide))}>{live[other(ourSide)].total.toFixed(1)}</b>. Undo to try other picks or bans.
                </p>
              </section>
            )}

            {partners.length > 0 && (
              <section className="grid gap-1">
                <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Pairs well with your picks</h3>
                <div className="flex flex-wrap gap-2">
                  {partners.map((r) => (
                    <button
                      key={r.champ}
                      onClick={() => record(r.champ)}
                      className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs hover:bg-accent"
                      title="Click to record for the current turn"
                    >
                      <ChampionIcon id={r.champ} name={idx.name(r.champ)} className="size-6" />
                      {idx.name(r.champ)} <span className="text-good">{r.label}</span>
                      {ourPool.has(r.champ) && <Star className="size-3 fill-current text-blue-side" />}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {answers.length > 0 && (
              <section className="grid gap-1">
                <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Answers to their picks</h3>
                {answers.map((g) => (
                  <div key={g.enemy} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted-foreground">vs {idx.name(g.enemy)} ({g.lane}):</span>
                    {g.answers.map((r) => (
                      <button key={r.champ} onClick={() => record(r.champ)} className="flex items-center gap-1 rounded-md border px-1.5 py-0.5 hover:bg-accent">
                        <ChampionIcon id={r.champ} name={idx.name(r.champ)} className="size-5" />
                        {idx.name(r.champ)} <span className="text-good">{r.label}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
