import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** The screen edges each side of sheet touches. */
const SAFE_EDGES = {
  left: "pt-safe-4 pb-safe-4 pl-safe-4",
  right: "pt-safe-4 pr-safe-4 pb-safe-4",
  bottom: "px-safe-4 pb-safe-4",
  top: "pt-safe-4 px-safe-4",
};

/** `SheetContent` has no top side: its bottom drawer, held to the other edge. */
const TOP_SIDE =
  "bottom-auto top-0 border-t-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top [&>button:last-child]:top-[max(1rem,env(safe-area-inset-top))]";

/**
 * The dim layer of a sheet whose dimming comes and goes while it is open. `SheetContent`'s
 * `overlay` cannot do that: a layer mounted later is a later portal, which paints over the sheet.
 * This one is mounted with the sheet, stays, and only changes colour.
 */
function SwitchableDim({ on }: { on: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        className={cn(
          "fixed inset-0 z-50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
          on && "bg-black/60",
        )}
      />
    </DialogPrimitive.Portal>
  );
}

/**
 * Every `Sheet`'s body: clear of the notch and home indicator, scrolling when it is taller than
 * the screen, with a finger sized close button.
 */
export function FitSheetContent({
  side = "right",
  dimmed,
  overlay,
  className,
  ...props
}: Omit<React.ComponentProps<typeof SheetContent>, "side"> & {
  side?: keyof typeof SAFE_EDGES;
  /** Give a boolean to switch the dimming while the sheet is open; replaces `overlay`. */
  dimmed?: boolean;
}) {
  return (
    <>
      {dimmed !== undefined && <SwitchableDim on={dimmed} />}
      <SheetContent
        side={side === "top" ? "bottom" : side}
        overlay={dimmed === undefined ? overlay : false}
        className={cn(
          "overflow-y-auto [&>button:last-child]:touch-target",
          side === "top" && TOP_SIDE,
          SAFE_EDGES[side],
          className,
        )}
        {...props}
      />
    </>
  );
}
