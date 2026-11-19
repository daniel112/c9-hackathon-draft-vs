import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export const initials = (name: string) =>
  name
    .replace(/[^A-Za-z ]/g, "")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);

/**
 * Official champion square from generated/icons (downloaded by `npm run icons`, bundled into the build).
 * Falls back to initials if the icon is missing, so the game still works without them.
 * Size it with className (e.g. "size-11").
 */
export function ChampionIcon(props: { id?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [props.id]);

  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary text-xs font-bold ring-1 ring-border",
        props.className,
      )}
    >
      {props.id && !failed ? (
        <img
          src={`/icons/${props.id}.png`}
          alt={props.name}
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          // Riot squares have a thin dark frame; zoom slightly to crop it.
          className="size-full scale-110 object-cover"
        />
      ) : (
        <span aria-label={props.name}>{initials(props.name)}</span>
      )}
    </div>
  );
}
