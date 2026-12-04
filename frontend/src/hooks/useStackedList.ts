import { useCallback, useState } from "react";
import { useIsDesktop } from "@/hooks/useIsDesktop";

/** 40rem, the width under which `stacked:` (index.css) stacks a row, plus the list's own p-1. */
const STACKS_UNDER_PX = 640 + 8;

/**
 * Whether the rows of a file list are stacked (`stacked:`), for a list whose fixed row height has
 * to be given in px. Put the ref on the box that holds the list; CSS decides the look, this only
 * has to agree with it.
 */
export function useStackedList(): [boolean, (el: HTMLElement | null) => void] {
  const isDesktop = useIsDesktop();
  const [narrow, setNarrow] = useState(false);
  const [observer] = useState(() =>
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const el = entries[entries.length - 1]?.target;
          if (el) setNarrow(el.clientWidth < STACKS_UNDER_PX);
        }),
  );
  const ref = useCallback(
    (el: HTMLElement | null) => {
      observer?.disconnect();
      if (!el) return;
      observer?.observe(el);
      setNarrow(el.clientWidth < STACKS_UNDER_PX);
    },
    [observer],
  );
  return [!isDesktop || narrow, ref];
}
