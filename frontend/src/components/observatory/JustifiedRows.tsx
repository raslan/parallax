import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useScrollMargin } from "@/hooks/useScrollMargin";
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
  /** Scroll the row holding this item id into the middle of the view, once per value. */
  scrollToId?: string | null;
}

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
  scrollToId,
}: JustifiedRowsProps<T>) {
  const [scroller, scrollParentRef] = useScrollParent();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const scrollMargin = useScrollMargin(contentRef, scroller);

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el;
      scrollParentRef(el);
    },
    [scrollParentRef],
  );

  // Width of the container; every row is re-fitted when it changes.
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setWidth(Math.floor(content.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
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
