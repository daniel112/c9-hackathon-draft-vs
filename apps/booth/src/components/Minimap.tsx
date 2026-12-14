import { useMemo, useState } from "react";
import { Bug, Castle, Crown, Eye, Flame, Home, Shield, Skull, Swords, type LucideIcon } from "lucide-react";
import {
  LIVE_OBJECTIVE_PIT,
  liveObjectives,
  type LiveObjective,
  minimapFrame,
  toMinimap,
  type DraftState,
  type MapStructure,
  type PositionsFile,
  type SimEvent,
  type StatsIndex,
} from "@draft-vs/shared";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "./ChampionIcon";

const PLAY_ICON: Record<NonNullable<SimEvent["kind"]>, LucideIcon> = {
  kill: Swords,
  dragon: Flame,
  baron: Crown,
  herald: Eye,
  grubs: Bug,
  atakhan: Skull,
  tower: Castle,
  inhibitor: Shield,
  nexus: Home,
};

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

/**
 * Summoner's Rift minimap for the simulated game. Champions follow real pro positions for their
 * role and minute (GRID); the latest play pulls the involved champions to where it happens.
 */
export function Minimap(props: {
  pos: PositionsFile;
  draft: DraftState;
  events: SimEvent[];
  /** events played so far */
  shown: number;
  seed: number;
  idx: StatsIndex;
}) {
  const { pos, draft, events, shown, seed, idx } = props;
  const frame = useMemo(() => minimapFrame(pos, draft, events, shown, seed), [pos, draft, events, shown, seed]);
  const [mapOk, setMapOk] = useState(true);
  const at = (p: { x: number; y: number }) => {
    const m = toMinimap(pos, p);
    return { left: pct(m.left), top: pct(m.top) };
  };
  const kills = events.slice(0, shown).reduce(
    // A fight can have kills on both sides (e.kills); older events count one kill for the side that made it.
    (k, e) => (e.kind === "kill" ? (e.kills ? { blue: k.blue + e.kills.blue, red: k.red + e.kills.red } : { ...k, [e.side]: k[e.side] + 1 }) : k),
    { blue: 0, red: 0 },
  );
  const PlayIcon = frame.play ? PLAY_ICON[frame.play.kind] : undefined;
  const live = useMemo(() => liveObjectives(events, shown, frame.minute), [events, shown, frame.minute]);

  return (
    <div className="relative aspect-square w-full overflow-hidden border bg-[#0b1a1f] select-none">
      {mapOk ? (
        <img
          src="/icons/map11.png"
          alt="Summoner's Rift"
          draggable={false}
          onError={() => setMapOk(false)}
          className="absolute inset-0 size-full object-cover opacity-90"
        />
      ) : (
        <div aria-hidden className="absolute inset-[8%] rotate-45 rounded-3xl border border-border/40" />
      )}

      {/* structures */}
      {pos.structures.map((s) => (
        <StructureMark key={s.id} s={s} destroyed={frame.destroyed.has(s.id)} style={at(s)} />
      ))}

      {/* objectives up on the map (spawned, not taken yet) */}
      {live.map((o) => {
        const p = pos.objectives[LIVE_OBJECTIVE_PIT[o]];
        return p ? (
          <img
            key={o}
            src={`/icons/objective-${OBJECTIVE_ICON[o]}.png`}
            alt={OBJECTIVE_NAME[o]}
            title={OBJECTIVE_NAME[o]}
            draggable={false}
            className="pointer-events-none absolute z-[6] w-[6%] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_0_4px_rgba(0,0,0,0.9)] animate-in fade-in zoom-in-75 duration-300"
            style={at(p)}
          />
        ) : null;
      })}

      {/* the current play */}
      {frame.play && PlayIcon && (
        <div key={shown} className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2" style={at(frame.play)}>
          <span
            className={cn(
              "absolute top-1/2 left-1/2 block size-16 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 opacity-70",
              frame.play.side === "blue" ? "border-blue-side" : "border-red-side",
            )}
          />
          <span
            className={cn(
              "relative grid size-7 place-items-center rounded-full text-white shadow-lg animate-in zoom-in-50",
              frame.play.side === "blue" ? "bg-blue-side" : "bg-red-side",
            )}
          >
            <PlayIcon className="size-4" />
          </span>
        </div>
      )}

      {/* champions */}
      {frame.champions.map((c) => (
        <div
          key={`${c.side}-${c.champ}`}
          title={idx.name(c.champ)}
          className={cn(
            "absolute w-[7.5%] -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-700 ease-in-out",
            c.active ? "z-20" : "z-10",
          )}
          style={at(c)}
        >
          <div
            className={cn(
              "relative aspect-square overflow-hidden rounded-full border-2 bg-black shadow-md transition-transform",
              c.side === "blue" ? "border-blue-side" : "border-red-side",
              c.active && "scale-115",
              !c.alive && "opacity-60 grayscale",
            )}
          >
            <ChampionIcon id={c.champ} name={idx.name(c.champ)} className="size-full scale-110 rounded-none text-sm ring-0" />
          </div>
          {!c.alive && (
            <span className="absolute inset-0 grid place-items-center text-lg font-black text-bad drop-shadow" aria-label="dead">
              ✕
            </span>
          )}
        </div>
      ))}

      {/* clock and kills */}
      <div className="absolute top-2 left-2 z-40 bg-black/75 px-2 py-0.5 text-sm font-semibold tabular-nums">
        {String(frame.minute).padStart(2, "0")}:00
      </div>
      <div className="absolute top-2 right-2 z-40 flex gap-2 bg-black/75 px-2 py-0.5 text-sm font-bold tabular-nums">
        <span className="text-blue-side">{kills.blue}</span>
        <span className="text-muted-foreground">–</span>
        <span className="text-red-side">{kills.red}</span>
      </div>
    </div>
  );
}

/** Riot's minimap icons (`npm run icons` saves them as /icons/objective-{name}.png, the same ones fogline uses). */
const OBJECTIVE_ICON: Record<LiveObjective, string> = {
  dragon: "dragon",
  elder: "dragon-elder",
  grubs: "grub",
  herald: "riftherald",
  atakhan: "atakhan-v",
  baron: "baron",
};
const OBJECTIVE_NAME: Record<LiveObjective, string> = {
  dragon: "Drake",
  elder: "Elder Dragon",
  grubs: "Void Grubs",
  herald: "Rift Herald",
  atakhan: "Atakhan",
  baron: "Baron Nashor",
};

function StructureMark(props: { s: MapStructure; destroyed: boolean; style: { left: string; top: string } }) {
  const { s, destroyed } = props;
  const color = s.side === "blue" ? "bg-blue-side" : "bg-red-side";
  const size = s.type === "nexus" ? "size-[4.2%]" : s.type === "inhibitor" ? "size-[2.6%]" : "size-[2.2%]";
  return (
    <span
      title={`${s.side} ${s.type}${s.lane !== "base" ? ` ${s.lane}` : ""}${destroyed ? " (destroyed)" : ""}`}
      className={cn(
        "absolute z-[5] -translate-x-1/2 -translate-y-1/2 border border-black/70 transition-all duration-500",
        size,
        s.type === "tower" ? "rotate-45 rounded-[2px]" : "rounded-full",
        destroyed ? "bg-neutral-600 opacity-40" : cn(color, "shadow-[0_0_6px_rgba(0,0,0,0.6)]"),
        s.type === "inhibitor" && !destroyed && "ring-2 ring-black/40",
      )}
      style={props.style}
    />
  );
}
