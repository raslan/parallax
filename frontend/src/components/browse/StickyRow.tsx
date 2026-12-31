import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one row that stays in view, and what belongs under it: the filters at the left and an
 * `ActionRow`. A container on desktop only: it would hold the phone's fixed action strip.
 */
export function StickyRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "group/row md:@container/row sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-x-2 gap-y-1 bg-background px-4 pt-2 pb-1 md:-mx-8 md:px-8",
        className,
      )}
    >
      {children}
    </div>
  );
}
