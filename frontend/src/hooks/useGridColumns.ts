import { useCallback, useState } from "react";

/** How many columns of `minWidth` fit in an element, as `VirtualizedGrid` counts them. */
export function useGridColumns(minWidth: number, gap = 12) {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const columns = width > 0 ? Math.max(1, Math.floor((width + gap) / (minWidth + gap))) : null;
  return [columns, ref] as const;
}
