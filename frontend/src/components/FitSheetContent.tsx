import * as React from "react";
import { SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** The screen edges each side of sheet touches. */
const SAFE_EDGES = {
  left: "pt-safe-4 pb-safe-4 pl-safe-4",
  right: "pt-safe-4 pr-safe-4 pb-safe-4",
  bottom: "px-safe-4 pb-safe-4",
};

/**
 * Every `Sheet`'s body: clear of the notch and home indicator, scrolling when it is taller than
 * the screen, with a finger sized close button.
 */
export function FitSheetContent({
  side = "right",
  className,
  ...props
}: React.ComponentProps<typeof SheetContent>) {
  return (
    <SheetContent
      side={side}
      className={cn(
        "overflow-y-auto [&>button:last-child]:touch-target",
        SAFE_EDGES[side],
        className,
      )}
      {...props}
    />
  );
}
