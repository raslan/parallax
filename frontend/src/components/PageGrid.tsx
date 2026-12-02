import { useCallback, useLayoutEffect, useRef } from "react";
import { VirtualizedGrid, type VirtualizedGridProps } from "@/components/VirtualizedGrid";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useScrollParent } from "@/hooks/useScrollParent";

/**
 * The grid or list of a file page. On desktop it fills the room left under the page's controls and
 * scrolls there; on a phone that room is too small, so the page scrolls as a whole and the controls
 * scroll away. The page root takes `md:h-full` (never a bare `h-full`) to match.
 */
export function PageGrid<T>(props: Omit<VirtualizedGridProps<T>, "scrollElement" | "maxHeight">) {
  const isDesktop = useIsDesktop();
  const [scroller, scrollParentRef] = useScrollParent();
  const listRef = useRef<HTMLDivElement | null>(null);
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      listRef.current = el;
      scrollParentRef(el);
    },
    [scrollParentRef],
  );

  // A grid that shares the page's scroller ignores `resetKey`, so the page is moved here: back to
  // the top of the list, and only if that has been scrolled past (the controls above it stay put).
  const { resetKey } = props;
  const shownKey = useRef(resetKey);
  useLayoutEffect(() => {
    if (shownKey.current === resetKey) return;
    shownKey.current = resetKey;
    const list = listRef.current;
    if (isDesktop || !scroller || !list) return;
    const top = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (top < 0) scroller.scrollBy({ top });
  }, [resetKey, isDesktop, scroller]);

  return (
    <div ref={ref} className="md:h-full">
      <VirtualizedGrid {...props} scrollElement={isDesktop ? undefined : scroller} />
    </div>
  );
}
