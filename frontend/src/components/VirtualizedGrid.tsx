import { useEffect, useEffectEvent, useMemo, useRef, useState, useLayoutEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMarquee } from "@/hooks/useMarquee";
import { useScrollMargin } from "@/hooks/useScrollMargin";
import { cn } from "@/lib/utils";

export interface VirtualizedGridProps<T> {
  items: T[];
  getKey: (item: T) => string | number;
  renderItem: (item: T, index: number) => React.ReactNode;
  /**
   * Grid mode only. The column count, for a grid whose columns do not follow from
   * `minColumnWidth`: a fixed count, or a function of the grid's width in px (keep its
   * identity stable).
   */
  columns?: number | ((width: number) => number);
  /**
   * Fixed row height in px. Always used in `mode: "list"` (rows there are a fixed
   * height by construction) and used in `mode: "grid"` only as the fallback when
   * `itemAspectRatio` is not supplied.
   */
  itemHeight: number;
  /**
   * Grid mode only. Width/height ratio of the card's aspect-ratio-constrained media
   * area (e.g. `1` for `aspect-square`, `16 / 9` for `aspect-video`). When given, the
   * row height is derived from the ACTUAL computed column width —
   * `columnWidth / itemAspectRatio + itemChromeHeight` — instead of the flat
   * `itemHeight`, so cards never outgrow their virtualized row and overlap.
   */
  itemAspectRatio?: number;
  /**
   * Grid mode only, paired with `itemAspectRatio`. Fixed px height of everything the
   * card renders outside the aspect-ratio media area (text block, padding, borders).
   * Defaults to 0.
   */
  itemChromeHeight?: number;
  /**
   * Opt in to real per-row measurement for rows whose height genuinely varies at
   * runtime and cannot be derived (e.g. a card that grows a progress bar or an
   * expandable error block). Costs a ResizeObserver per mounted row — leave off for
   * fixed-height rows and for grid rows sized via `itemAspectRatio`.
   */
  dynamicHeight?: boolean;
  minColumnWidth?: number;
  mode: "grid" | "list";
  gap?: number;
  /**
   * When set, the scroll container sizes to its content and is capped at this CSS
   * length (e.g. `"70vh"`), so a handful of items doesn't leave a large blank area.
   * When omitted, the container fills its parent's height.
   */
  maxHeight?: string;
  /**
   * When this value changes identity, the scroll position resets to the top. Pass
   * something that changes with the caller's filter/sort/library selection (e.g.
   * `` `${sortKey}-${sortDir}-${search}` ``) so switching filters doesn't leave the
   * viewport stranded mid-list against a shorter result set.
   */
  resetKey?: string | number;
  /**
   * Virtualise against an ancestor's scroll position instead of owning a scroller:
   * several grids (and other content) can then share one page-level scroll. Passing
   * the prop at all (even `null`, while the element is still being found) switches
   * the grid to this mode; it then renders at its natural height and ignores
   * `maxHeight` and `resetKey` (the owner of the scroller resets it).
   */
  scrollElement?: HTMLElement | null;
  /**
   * Scroll the row holding the item with this key into the middle of the view, once per
   * value. Pass `null` (or leave unset) for no scrolling.
   */
  scrollToKey?: string | number | null;
  /** `"auto"` scrolls for `scrollToKey` only as far as needed. */
  scrollAlign?: "center" | "auto";
  /**
   * Drag-to-select: called once when a drag begins (`additive` = a modifier key is
   * held, so the existing selection should be kept), then `onMarquee` with the keys
   * of every item under the box on each pointer move. Spread `marqueeProps` from
   * `useSelection` onto both. Not supported with `dynamicHeight` (row positions are
   * only known after measuring).
   */
  onMarqueeStart?: (additive: boolean) => void;
  onMarquee?: (keys: readonly (string | number)[]) => void;
}

export function VirtualizedGrid<T>({
  items,
  getKey,
  renderItem,
  columns,
  itemHeight,
  itemAspectRatio,
  itemChromeHeight = 0,
  dynamicHeight = false,
  minColumnWidth = 200,
  mode,
  gap = 12,
  maxHeight,
  resetKey,
  scrollElement,
  scrollToKey,
  scrollAlign = "center",
  onMarqueeStart,
  onMarquee,
}: VirtualizedGridProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState(1);
  const [columnWidth, setColumnWidth] = useState(0);
  const shared = scrollElement !== undefined;
  // Distance from the top of the shared scroller's content to this grid's content.
  const scrollMargin = useScrollMargin(contentRef, shared ? scrollElement : null);

  // The marquee reads whichever element actually scrolls.
  const scrollRef = useMemo(
    () => ({
      get current() {
        return scrollElement ?? parentRef.current;
      },
    }),
    [scrollElement],
  );

  useLayoutEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    if (mode === "list") {
      setColumnCount(1);
      return;
    }
    const compute = () => {
      // clientWidth includes the scroll container's own padding (the `p-1` below,
      // which keeps card rings/borders/shadows off the clipped scroll edge) —
      // subtract it so column math is against the real content width.
      const cs = getComputedStyle(el);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const width = el.clientWidth - padX;
      const cols =
        typeof columns === "function"
          ? columns(width)
          : (columns ?? Math.max(1, Math.floor((width + gap) / (minColumnWidth + gap))));
      setColumnCount(cols);
      setColumnWidth(Math.max(0, (width - gap * (cols - 1)) / cols));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, minColumnWidth, gap, columns]);

  // In list mode there's a single column, so `gap` is not spacing between anything —
  // adding it to the row height would append a dead band under every row.
  const rowGap = mode === "list" ? 0 : gap;

  // Grid rows derive their height from the real column width whenever the caller told
  // us the card's aspect ratio; otherwise fall back to the flat itemHeight.
  const rowHeight =
    mode === "grid" && itemAspectRatio && columnWidth > 0
      ? columnWidth / itemAspectRatio + itemChromeHeight
      : itemHeight;

  const rowCount = Math.ceil(items.length / columnCount);

  // TanStack Virtual returns functions the React Compiler cannot memoize, so it leaves this
  // component alone (nothing to fix here); the rule just reports that.
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => (shared ? scrollElement : parentRef.current),
    estimateSize: () => rowHeight,
    overscan: 4,
    gap: rowGap,
    scrollMargin,
    // It scrolls to this offset when it mounts; a shared page is already where it should be.
    initialOffset: () => scrollElement?.scrollTop ?? 0,
  });

  // `estimateSize` isn't itself a measurement-cache dependency inside the virtualizer,
  // so a `rowHeight` change (e.g. the same column count at a different column width)
  // wouldn't otherwise invalidate already-cached row measurements. Force a re-measure
  // whenever the derived height changes.
  useLayoutEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);

  // A filter/sort/library change swaps `items` for an unrelated set, but the browser
  // keeps whatever scrollTop the old, longer list had (just clamped to the new
  // content height) — so the viewport lands mid-list instead of at the top. Reset
  // explicitly whenever the caller's resetKey changes.
  useLayoutEffect(() => {
    if (resetKey === undefined || shared) return;
    parentRef.current?.scrollTo({ top: 0 });
  }, [resetKey, shared]);

  // Bring the row holding `scrollToKey` into the middle of the view, once per value (a later
  // change of `items` does not scroll again, so the user's own scrolling is left alone).
  const scrolledFor = useRef<string | number | null>(null);
  const bringIntoView = useEffectEvent((key: typeof scrollToKey, list: typeof items) => {
    if (key == null) {
      scrolledFor.current = null;
      return;
    }
    if (scrolledFor.current === key) return;
    const at = list.findIndex((it) => getKey(it) === key);
    if (at === -1) return;
    scrolledFor.current = key;
    rowVirtualizer.scrollToIndex(Math.floor(at / columnCount), { align: scrollAlign });
  });
  useEffect(() => bringIntoView(scrollToKey, items), [scrollToKey, items]);

  const marquee = useMarquee({
    scrollRef,
    contentRef,
    enabled: !!onMarquee && !dynamicHeight,
    geometry: {
      count: items.length,
      columns: columnCount,
      // A list row spans the full width, so any width past the pointer will do.
      colWidth: mode === "list" ? 1e9 : columnWidth,
      colGap: mode === "list" ? 0 : gap,
      rowHeight,
      rowGap,
    },
    onStart: (additive) => onMarqueeStart?.(additive),
    onChange: (indexes) =>
      onMarquee?.(
        indexes.flatMap((i) => {
          const item = items[i];
          return item === undefined ? [] : [getKey(item)];
        }),
      ),
  });

  return (
    <div
      ref={parentRef}
      className={cn(!shared && "p-1", marquee.box && "select-none")}
      style={
        shared
          ? undefined
          : maxHeight
            ? { overflow: "auto", maxHeight }
            : { overflow: "auto", height: "100%" }
      }
      onPointerDown={marquee.onPointerDown}
    >
      <div
        ref={contentRef}
        style={{
          height: rowVirtualizer.getTotalSize(),
          position: "relative",
          width: "100%",
        }}
      >
        {marquee.box && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-20 rounded-sm border border-primary bg-primary/20"
            style={{
              left: marquee.box.left,
              top: marquee.box.top,
              width: marquee.box.right - marquee.box.left,
              height: marquee.box.bottom - marquee.box.top,
            }}
          />
        )}
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const start = virtualRow.index * columnCount;
          const rowItems = items.slice(start, start + columnCount);
          // A list row is one item: key it by that item, so a re-sort or filter moves the same
          // element (and keeps its focus) instead of rebuilding it under a new index.
          const first = rowItems[0];
          const rowKey = mode === "list" && first !== undefined ? getKey(first) : virtualRow.key;
          return (
            <div
              key={rowKey}
              data-index={virtualRow.index}
              ref={dynamicHeight ? rowVirtualizer.measureElement : undefined}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                // With dynamic measurement the row must be free to size to its content,
                // otherwise we'd just be measuring the estimate back again.
                ...(dynamicHeight ? {} : { height: rowHeight }),
                transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                display: "grid",
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                gap: rowGap,
              }}
            >
              {rowItems.map((item, i) => (
                <div key={getKey(item)}>{renderItem(item, start + i)}</div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
