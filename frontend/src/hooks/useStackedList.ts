import { useCallback, useState } from "react";
import { useIsDesktop } from "@/hooks/useIsDesktop";

/** 40rem, the width under which `stacked:` (index.css) stacks a row. */
const STACKS_UNDER_PX = 640;

/**
 * Whether the rows of a file list are stacked (`stacked:`), for a list whose fixed row height has
 * to be given in px. Put the ref on the box that holds the list; CSS decides the look, this only
 * has to agree with it. `inset` is the width that box has beyond its rows: by default the `p-1`
 * of a `VirtualizedGrid` that owns its scroller, 0 for one on a shared scroller.
 */
export function useStackedList(inset = 8): [boolean, (el: HTMLElement | null) => void] {
  const isDesktop = useIsDesktop();
  const stacksUnder = STACKS_UNDER_PX + inset;
  const [narrow, setNarrow] = useState(false);
  const [observer] = useState(() =>
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const el = entries[entries.length - 1]?.target;
          if (el) setNarrow(el.clientWidth < stacksUnder);
        }),
  );
  const ref = useCallback(
    (el: HTMLElement | null) => {
      observer?.disconnect();
      if (!el) return;
      observer?.observe(el);
      setNarrow(el.clientWidth < stacksUnder);
    },
    [observer, stacksUnder],
  );
  return [!isDesktop || narrow, ref];
}
