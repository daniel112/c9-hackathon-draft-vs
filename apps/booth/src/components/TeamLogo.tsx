import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const FILLER = /^(esports|gaming|team|club)$/i;

/** "Cloud9 Kia" → "C9", "G2 Esports" → "G2", "100 Thieves" → "100", "Hanwha Life Esports" → "HL", "DN FREECS" → "DF". */
export function teamMonogram(name: string): string {
  const words = name.split(/[\s.]+/).filter((w) => w && !FILLER.test(w));
  const first = words[0] ?? name;
  if (/^\d+$/.test(first)) return first.slice(0, 3); // "100 Thieves" → "100"
  if (/\d/.test(first) && first.length <= 6) return (first[0]! + first.replace(/\D/g, "")).toUpperCase().slice(0, 3);
  if (words.length === 1) return first.slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/**
 * Pro team logo from /team-logos/{teamId}.png (local, git-ignored team-logos/ folder).
 * Falls back to a monogram badge, so it always renders something. Size it with className.
 */
export function TeamLogo(props: { id?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [props.id]);

  if (!props.id || failed)
    return (
      <span
        aria-label={props.name}
        title={props.name}
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-[0.55rem] font-black tracking-tight text-foreground ring-1 ring-border",
          props.className,
        )}
      >
        {teamMonogram(props.name)}
      </span>
    );
  return (
    <img
      src={`/team-logos/${props.id}.png`}
      alt={props.name}
      title={props.name}
      draggable={false}
      onError={() => setFailed(true)}
      // Thin light outline so dark logos (DRX, Dignitas…) stay visible on the black background.
      className={cn(
        "size-6 shrink-0 object-contain drop-shadow-[0_0_1px_rgb(255_255_255/0.85)] [filter:drop-shadow(0_0_1px_rgb(255_255_255/0.85))_drop-shadow(0_0_0.5px_rgb(255_255_255/0.85))]",
        props.className,
      )}
    />
  );
}
