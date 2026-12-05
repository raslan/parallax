import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Distance in px from the top of a scroller's content to the top of `content`, for a list
 * virtualised against a scroller it does not own. Content above the list (headings, filters,
 * other lists) can change height at any time, so this re-measures when the scroller or any
 * ancestor between it and `content` resizes.
 */
export function useScrollMargin(
  content: RefObject<HTMLElement | null>,
  scroller: HTMLElement | null | undefined,
): number {
  const [margin, setMargin] = useState(0);

  useLayoutEffect(() => {
    const el = content.current;
    if (!el || !scroller) return;
    const measure = () => {
      const next = Math.round(
        el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop,
      );
      setMargin((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    for (let node = el.parentElement; node && node !== scroller; node = node.parentElement) {
      ro.observe(node);
    }
    return () => ro.disconnect();
  }, [content, scroller]);

  // A grid that goes back to its own scroller (a window widened to desktop) has no margin.
  return scroller ? margin : 0;
}
