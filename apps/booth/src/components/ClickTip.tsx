import * as React from "react";
import { useState } from "react";
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A score explainer that also opens on a click (where the help cursor shows), not only on hover or focus.
 * Moving away, Escape or clicking elsewhere closes it. Radix closes a tooltip on pointer down and click, so the
 * trigger's handlers stop that and open it instead. `delay` is how long the pointer must rest before it opens
 * on hover (ms; the app's default when left out).
 */
export function ClickTip(props: { children: React.ReactNode; delay?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip delayDuration={props.delay} open={open} onOpenChange={setOpen}>
      {React.Children.map(props.children, (child) =>
        React.isValidElement(child) && child.type === TooltipTrigger
          ? React.cloneElement(child as React.ReactElement<React.ComponentProps<typeof TooltipTrigger>>, {
              onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
              onClick: (e: React.MouseEvent) => {
                e.preventDefault();
                setOpen(true);
              },
            })
          : child,
      )}
    </Tooltip>
  );
}
