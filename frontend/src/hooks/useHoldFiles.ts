import { useEffect, useLayoutEffect, useRef } from "react";
import { findScrollParent } from "@/hooks/useScrollParent";

/**
 * Keeps the files still when a row above them comes, goes (`open`) or grows, by scrolling the page by its
 * height, so the next tick or a running drag lands where it was aimed. `rowRef` goes on that row
 * and `areaRef` on something always there beside it, in the same flex box. `always`: the row
 * comes with the page's content instead of by a click, so only its growing moves the page.
 */
export function useHoldFiles(open: boolean, always = false) {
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

  // After every render, not only when `open` changes: the row also grows as it has more to say.
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area || (!open && added.current === 0)) return;
    const row = rowRef.current;
    const gap = parseFloat(getComputedStyle(area.parentElement!).rowGap) || 0;
    const height = open && row ? row.offsetHeight + gap : 0;
    if (height === added.current) return;
    if (always && (height === 0 || added.current === 0)) {
      added.current = height;
      return;
    }
    const scroller = findScrollParent(area);
    const { style } = scroller;
    // The browser makes the same correction once scrolled, but not at the top, and cuts the
    // position short at the bottom. So its own is off until painted, and this counts from `at`.
    style.overflowAnchor = "none";
    scroller.scrollTop = at.current + height - added.current;
    at.current = scroller.scrollTop;
    added.current = height;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.overflowAnchor = "";
      });
    });
  });

  return { rowRef, areaRef };
}
