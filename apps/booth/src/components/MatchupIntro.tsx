import { useEffect, useMemo, useRef, useState } from "react";
import { createRng, type Side, type StatsIndex } from "@draft-vs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TeamLogo } from "./TeamLogo";

/** Height of one roulette row, px (the reel's maths depends on it). */
const ROW = 200;
const SPIN_MS = 3400;
const HOLD_MS = 1800;

/**
 * Full-screen matchup cinematic for Pro draft vs AI: your team on one side, a roulette of pro
 * teams on the other that slows down and lands on your (already chosen) random opponent.
 * Click, Enter or Skip to jump straight to the draft.
 */
export function MatchupIntro(props: {
  idx: StatsIndex;
  mine: string;
  opponent: string;
  mySide: Side;
  playerName: string;
  seed: number;
  onDone: () => void;
}) {
  const { idx } = props;
  const reduceMotion = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const teams = useMemo(() => idx.teamList.filter((t) => t.games >= 30), [idx]);
  // The reel: other teams shuffled, three times over, ending on the real opponent.
  const reel = useMemo(() => {
    const rng = createRng(props.seed);
    const others = teams.filter((t) => t.id !== props.mine && t.id !== props.opponent);
    const shuffled = [...others];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    const opp = teams.find((t) => t.id === props.opponent);
    return [...shuffled, ...shuffled, ...shuffled.slice(0, 8), ...(opp ? [opp] : [])];
  }, [teams, props.mine, props.opponent, props.seed]);

  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState(reduceMotion);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    props.onDone();
  };

  useEffect(() => {
    if (reduceMotion) return;
    const t = setTimeout(() => setSpinning(true), 400);
    // Reveal even if the transition's end event never fires (e.g. a background tab throttles it).
    const fallback = setTimeout(() => setRevealed(true), 400 + SPIN_MS + 300);
    return () => {
      clearTimeout(t);
      clearTimeout(fallback);
    };
  }, [reduceMotion]);
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(finish, HOLD_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " ") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mine = teams.find((t) => t.id === props.mine) ?? idx.teamList.find((t) => t.id === props.mine);
  const opp = idx.teamList.find((t) => t.id === props.opponent);
  const oppSide: Side = props.mySide === "blue" ? "red" : "blue";
  const record = (t?: { games: number; wins: number }) => (t ? `${t.wins}–${t.games - t.wins}` : "");
  const tint = (s: Side) => (s === "blue" ? "from-blue-side/45" : "from-red-side/45");
  const sideLabel = (s: Side) => (s === "blue" ? "Blue side" : "Red side");
  const offset = spinning || revealed ? -(reel.length - 1) * ROW : 0;

  return (
    <div
      role="dialog"
      aria-label="Matchup"
      onClick={finish}
      className="fixed inset-0 z-50 grid cursor-pointer grid-rows-[1fr_auto] bg-black"
    >
      <div className="grid min-h-0 grid-cols-1 md:grid-cols-[1fr_auto_1fr]">
        {/* your team */}
        <section className={cn("relative grid place-items-center overflow-hidden bg-linear-to-br to-black p-8", tint(props.mySide))}>
          <div className="grid justify-items-center gap-4 text-center animate-in slide-in-from-left-16 duration-700">
            {mine && <TeamLogo id={mine.id} name={mine.name} className="size-36 text-3xl md:size-48" />}
            <div className="font-heading text-4xl font-black tracking-wide uppercase md:text-6xl">{mine?.name}</div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <span className={cn("rounded-full border px-3 py-1 font-semibold", props.mySide === "blue" ? "border-blue-side text-blue-side" : "border-red-side text-red-side")}>
                {sideLabel(props.mySide)}
              </span>
              <span className="rounded-full border px-3 py-1 tabular-nums">Record {record(mine)}</span>
            </div>
            <div className="text-muted-foreground">{props.playerName}</div>
          </div>
        </section>

        {/* VS */}
        <div className="relative z-10 grid place-items-center px-6 py-4">
          <span
            className={cn(
              "font-heading text-7xl font-black text-primary drop-shadow-[0_0_24px_var(--c9-blue)] md:text-9xl",
              revealed ? "animate-in zoom-in-150 duration-300" : "animate-pulse",
            )}
          >
            VS
          </span>
        </div>

        {/* opponent roulette */}
        <section className={cn("relative grid place-items-center overflow-hidden bg-linear-to-bl to-black p-8", tint(oppSide))}>
          <div className="grid justify-items-center gap-4 text-center">
            <div
              className={cn(
                "relative overflow-hidden rounded-2xl border-2 bg-black/40 transition-colors duration-500",
                revealed ? (oppSide === "blue" ? "border-blue-side" : "border-red-side") : "border-border",
              )}
              style={{ height: ROW, width: "min(420px, 80vw)" }}
            >
              <div
                className="will-change-transform"
                style={{
                  transform: `translateY(${offset}px)`,
                  transition: reduceMotion ? "none" : `transform ${SPIN_MS}ms cubic-bezier(0.08, 0.75, 0.12, 1)`,
                }}
                onTransitionEnd={() => setRevealed(true)}
              >
                {reel.map((t, i) => (
                  <div key={`${t.id}-${i}`} className="grid place-items-center gap-2" style={{ height: ROW }}>
                    <TeamLogo id={t.id} name={t.name} className="size-28 text-2xl" />
                    <div className="max-w-full truncate px-4 font-heading text-2xl font-black uppercase">{t.name}</div>
                  </div>
                ))}
              </div>
              {/* fade the reel's edges */}
              <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-linear-to-b from-black to-transparent" />
              <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-black to-transparent" />
            </div>
            <div className={cn("flex flex-wrap items-center justify-center gap-2 text-sm transition-opacity duration-500", revealed ? "opacity-100" : "opacity-0")}>
              <span className={cn("rounded-full border px-3 py-1 font-semibold", oppSide === "blue" ? "border-blue-side text-blue-side" : "border-red-side text-red-side")}>
                {sideLabel(oppSide)}
              </span>
              <span className="rounded-full border px-3 py-1 tabular-nums">Record {record(opp)}</span>
            </div>
            <div className="text-muted-foreground">{revealed ? "Your opponent" : "Finding your opponent…"}</div>
          </div>
        </section>
      </div>

      <div className="flex justify-center p-4">
        <Button variant="ghost" size="sm" onClick={finish} className="text-muted-foreground">
          Skip · Enter
        </Button>
      </div>
    </div>
  );
}
