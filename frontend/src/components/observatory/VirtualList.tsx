import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useScrollParent } from "@/hooks/useScrollParent";

/**
 * A list of equal-height rows virtualised against the layout's scroller, so only the rows on
 * screen (plus a few) are mounted. Rows move by transform only.
 */
export function VirtualList<T extends { id: string }>({
  items,
  rowHeight,
  renderItem,
  scrollToId,
}: {
  /** Scroll the row with this id into the middle of the view, once per value. */
  scrollToId?: string | null;
  items: T[];
  /** Height of every row in px, including its gap. */
  rowHeight: number;
  renderItem: (item: T) => ReactNode;
}) {
  const [scroller, scrollParentRef] = useScrollParent();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el;
      scrollParentRef(el);
    },
    [scrollParentRef],
  );

  // Distance from the top of the scroller's content (the header above can change height).
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || !scroller) return;
    const measure = () => {
      const next = Math.round(
        content.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop,
      );
      setScrollMargin((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  // TanStack Virtual returns functions the React Compiler cannot memoize, so it leaves this
  // component alone (nothing to fix here); the rule just reports that.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: () => rowHeight,
    overscan: 6,
    scrollMargin,
  });

  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!scrollToId) {
      scrolledFor.current = null;
      return;
    }
    if (scrolledFor.current === scrollToId) return;
    const at = items.findIndex((it) => it.id === scrollToId);
    if (at === -1) return;
    scrolledFor.current = scrollToId;
    virtualizer.scrollToIndex(at, { align: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToId, items]);

  return (
    <div
      ref={setRef}
      style={{ position: "relative", width: "100%", height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((vr) => {
        const item = items[vr.index];
        if (!item) return null;
        return (
          <div
            key={item.id}
            data-index={vr.index}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: rowHeight,
              transform: `translateY(${vr.start - scrollMargin}px)`,
            }}
          >
            {renderItem(item)}
          </div>
        );
      })}
    </div>
  );
}
