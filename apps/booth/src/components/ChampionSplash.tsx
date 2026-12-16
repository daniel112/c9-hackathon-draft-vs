import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "./ChampionIcon";

/**
 * Champion splash art (generated/icons/splash/{id}.jpg from `npm run icons`) filling its parent,
 * for the draft banners. Falls back to the square icon if the art is missing.
 * The parent must be `relative` with a size.
 */
export function ChampionSplash(props: { id: string; name: string; className?: string; /** load only when scrolled near */ lazy?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [props.id]);

  if (failed)
    return (
      <div className={cn("absolute inset-0 grid place-items-center bg-secondary", props.className)}>
        <ChampionIcon id={props.id} name={props.name} className="size-14" />
      </div>
    );
  return (
    <img
      src={`/icons/splash/${props.id}.jpg`}
      alt={props.name}
      draggable={false}
      loading={props.lazy ? "lazy" : undefined}
      onError={() => setFailed(true)}
      // Centered art: keep the face in frame when cropped to a wide banner.
      className={cn("absolute inset-0 size-full object-cover object-[center_30%]", props.className)}
    />
  );
}
