import type * as React from "react";
import { DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Every `Dialog`'s body: on a phone it keeps off the screen edges and scrolls inside instead of
 * running off the top and bottom, and its close button (`onClose`) is finger sized.
 */
export function FitDialogContent({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      className={cn(
        "mx-safe-4 max-h-(--dialog-max-h) overflow-y-auto [&>button:first-child]:touch-target",
        className,
      )}
      {...props}
    />
  );
}
