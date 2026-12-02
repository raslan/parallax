import * as React from "react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";

/**
 * Body for the non-modal settings panels (Compress, Splice, YouTube options).
 * On the desktop layout it's the usual right-hand panel; on phones it becomes a
 * bottom sheet capped at 60% of the screen, so the list above it stays visible and
 * tappable instead of being covered edge to edge.
 */
export function PanelSheetContent({
  className,
  ...props
}: Omit<React.ComponentProps<typeof FitSheetContent>, "side">) {
  const mobile = !useIsDesktop();
  return (
    <FitSheetContent
      side={mobile ? "bottom" : "right"}
      // `sm:w-full` too: a panel's own `sm:` width is for the side panel, and a phone on its
      // side is wider than `sm`.
      className={cn(className, mobile && "w-full max-h-[60dvh] max-w-none rounded-t-xl sm:w-full")}
      {...props}
    />
  );
}
PanelSheetContent.displayName = "PanelSheetContent";
