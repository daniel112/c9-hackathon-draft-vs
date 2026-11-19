import { useState } from "react";
import type { Lane } from "@draft-vs/shared";
import { cn } from "@/lib/utils";

const SHORT: Record<Lane, string> = { top: "TOP", jungle: "JG", mid: "MID", bot: "BOT", support: "SUP" };

/** Riot's position icon (generated/icons/lane-{lane}.png, from `npm run icons`), shown white. Falls back to a short label. */
export function LaneIcon(props: { lane: Lane; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return <span className={cn("text-[0.6rem] font-bold text-muted-foreground", props.className)}>{SHORT[props.lane]}</span>;
  return (
    <img
      src={`/icons/lane-${props.lane}.png`}
      alt={props.lane}
      title={props.lane[0]!.toUpperCase() + props.lane.slice(1)}
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("size-6 shrink-0 brightness-0 invert", props.className)}
    />
  );
}
