import { useEffect, useLayoutEffect, useRef } from "react";
import { findScrollParent } from "@/hooks/useScrollParent";

/**
 * Keeps the files still when a row (`open`) comes or goes above them, by scrolling the page by its
 * height, so the next tick or a running drag lands where it was aimed. `rowRef` goes on that row
 * and `areaRef` on something always there beside it, in the same flex box.
 */
export function useHoldFiles(open: boolean) {
  const areaRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const added = useRef(0);
  const at = useRef(0);

  useEffect(() => {
    if (!areaRef.current) return;
    const scroller = findScrollParent(areaRef.current);
    const note = () => {
      at.current = scroller.scrollTop;
    };
    note();
    scroller.addEventListener("scroll", note, { passive: true });
    return () => scroller.removeEventListener("scroll", note);
  }, []);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area || (!open && added.current === 0)) return;
    const scroller = findScrollParent(area);
    const { style } = scroller;
    const row = rowRef.current;
    const gap = parseFloat(getComputedStyle(area.parentElement!).rowGap) || 0;
    const height = open && row ? row.offsetHeight + gap : 0;
    // The browser makes the same correction once scrolled, but not at the top, and cuts the
    // position short at the bottom. So its own is off until painted, and this counts from `at`.
    style.overflowAnchor = "none";
    scroller.scrollTop = at.current + height - added.current;
    added.current = height;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        style.overflowAnchor = "";
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      style.overflowAnchor = "";
    };
  }, [open]);

  return { rowRef, areaRef };
}
