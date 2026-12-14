import { cn } from "@/lib/utils";
import type { ChampId } from "@draft-vs/shared";

/**
 * A wall of champion splash art in two columns that drift slowly in opposite directions at different
 * speeds (a parallax feel), dimmed so text on top stays readable. Each column's cards are rendered twice
 * and the column moves by exactly half its height, so the loop is seamless. With reduced motion turned on
 * the wall stands still.
 */
export function SplashWall(props: { champions: ChampId[]; className?: string }) {
  const half = Math.ceil(props.champions.length / 2);
  const columns = [props.champions.slice(0, half), props.champions.slice(half)];
  return (
    <div aria-hidden className={cn("pointer-events-none grid grid-cols-2 gap-3 overflow-hidden px-1.5", props.className)}>
      {columns.map((list, i) => (
        <div key={i} className={cn("flex flex-col motion-reduce:animate-none", i === 0 ? "animate-wall-up" : "-mt-24 animate-wall-down")}>
          {[...list, ...list].map((c, k) => (
            // Spacing is padding, not gap, so the doubled list is exactly twice one list's height.
            <div key={k} className="pb-3">
              <img
                src={`/icons/splash/${c}.jpg`}
                alt=""
                draggable={false}
                className="aspect-[2.4/1] w-full rounded-lg object-cover object-[center_25%] brightness-[0.6] saturate-[0.9]"
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
