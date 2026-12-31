import type { ReactNode } from "react";

/**
 * The one row that stays in view, and what belongs under it: the filters at the left and an
 * `ActionRow`. A container on desktop only: it would hold the phone's fixed action strip.
 */
export function StickyRow({ children }: { children: ReactNode }) {
  return (
    <div className="group/row md:@container/row sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-2 bg-background px-4 py-2 md:-mx-8 md:px-8">
      {children}
    </div>
  );
}
