import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useScrollParent } from "@/hooks/useScrollParent";
import { layoutRows, type JustifiedInput } from "@/lib/justifiedRows";

interface JustifiedRowsProps<T extends JustifiedInput> {
  items: T[];
  /** `index` is the item's position in `items`, for a capped enter stagger. */
  renderItem: (item: T, size: { width: number; height: number }, index: number) => React.ReactNode;
  /** Target row height in px. */
  rowHeight: number;
  gap: number;
  /** Floor for a row's height; wins on narrow widths. */
  minHeight?: number;
  /**
   * Called when the last few rows are on screen, to load more. Fires once per
   * `items.length` (so once per loaded page); the callback's identity does not matter.
   * If a page adds no items, it will not fire again until the length changes.
   */
  onNearEnd?: () => void;
  /** Scroll the row holding this item id into the middle of the view, once per value. */
  scrollToId?: string | null;
}

const NEAR_END_ROWS = 3;

/**
 * Justified rows virtualised by row against the layout's scroller. Reflow (a width
 * change re-fits every row) moves rows with a transform transition only.
 */
export function JustifiedRows<T extends JustifiedInput>({
  items,
  renderItem,
  rowHeight,
  gap,
  minHeight,
  onNearEnd,
  scrollToId,
}: JustifiedRowsProps<T>) {
  const [scroller, scrollParentRef] = useScrollParent();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [scrollMargin, setScrollMargin] = useState(0);

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el;
      scrollParentRef(el);
    },
    [scrollParentRef],
  );

  // Width of the container, and its distance from the top of the scroller's content
  // (content above can change height, so re-measure when the scroller resizes).
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || !scroller) return;
    const measure = () => {
      setWidth(Math.floor(content.getBoundingClientRect().width));
      const next = Math.round(
        content.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop,
      );
      setScrollMargin((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  const rows = useMemo(
    () => layoutRows(items, width, { targetHeight: rowHeight, gap, minHeight }),
    [items, width, rowHeight, gap, minHeight],
  );
  const byId = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const indexById = useMemo(() => new Map(items.map((it, i) => [it.id, i])), [items]);

  // TanStack Virtual returns functions the React Compiler cannot memoize, so it leaves this
  // component alone (nothing to fix here); the rule just reports that.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: (i) => rows[i]?.height ?? rowHeight,
    overscan: 4,
    gap,
    scrollMargin,
  });

  // Row heights change on reflow; the virtualizer caches sizes, so drop them.
  useLayoutEffect(() => {
    virtualizer.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!scrollToId) {
      scrolledFor.current = null;
      return;
    }
    if (scrolledFor.current === scrollToId) return;
    const at = rows.findIndex((r) => r.items.some((c) => c.id === scrollToId));
    if (at === -1) return;
    scrolledFor.current = scrollToId;
    virtualizer.scrollToIndex(at, { align: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToId, rows]);

  const virtualRows = virtualizer.getVirtualItems();
  const lastIndex = virtualRows.length ? virtualRows[virtualRows.length - 1]!.index : -1;
  const onNearEndRef = useRef(onNearEnd);
  const firedFor = useRef(-1);
  useEffect(() => {
    onNearEndRef.current = onNearEnd;
  });
  const near = rows.length > 0 && lastIndex >= rows.length - NEAR_END_ROWS;
  // A shrunk or replaced list (new filter) is a fresh list: forget what was fired for.
  const prevList = useRef({ length: 0, first: items[0]?.id });
  const first = items[0]?.id;
  useEffect(() => {
    if (items.length < prevList.current.length || first !== prevList.current.first) {
      firedFor.current = -1;
    }
    prevList.current = { length: items.length, first };
  }, [items.length, first]);
  useEffect(() => {
    if (!near || firedFor.current === items.length) return;
    firedFor.current = items.length;
    onNearEndRef.current?.();
  }, [near, items.length, first]);

  return (
    <div
      ref={setRef}
      style={{ position: "relative", width: "100%", height: virtualizer.getTotalSize() }}
    >
      {virtualRows.map((vr) => {
        const row = rows[vr.index];
        if (!row) return null;
        return (
          <div
            key={vr.index}
            data-index={vr.index}
            className="transition-transform duration-200 ease-out"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: row.height,
              transform: `translateY(${vr.start - scrollMargin}px)`,
              display: "flex",
              gap,
            }}
          >
            {row.items.map((cell) => {
              const item = byId.get(cell.id);
              if (!item) return null;
              return (
                <div key={cell.id} style={{ width: cell.width, height: row.height, flex: "none" }}>
                  {renderItem(
                    item,
                    { width: cell.width, height: row.height },
                    indexById.get(cell.id) ?? 0,
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
