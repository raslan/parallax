import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * The footer of a sheet (`FitSheetContent`) that stays in reach while the sheet scrolls. The last
 * child of the sheet's column; give it the sheet's background where that is not the default.
 */
export function StickySheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("sheet-footer border-t bg-[hsl(var(--sidebar))] px-4 pt-4", className)}
      {...props}
    />
  );
}
