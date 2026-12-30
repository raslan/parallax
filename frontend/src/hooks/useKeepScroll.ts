import { useLayoutEffect } from "react";

const KEY = "parallax-scroll";
const KEEP = 50;
/** How long a page may take to be tall enough again before we stop trying. */
const SETTLE_MS = 3000;

let positions: Map<string, number> | null = null;

function saved(): Map<string, number> {
  if (positions) return positions;
  try {
    positions = new Map(JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as [string, number][]);
  } catch {
    positions = new Map();
  }
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...(positions ?? [])].slice(-KEEP)));
    } catch {
      // storage unavailable: positions last until the page is reloaded
    }
  });
  return positions;
}

/**
 * Remembers how far down each place (`key`) was scrolled and returns there; a place not seen
 * before starts at the top. `key` is null until the place is known.
 */
export function useKeepScroll(scroller: HTMLElement | null, key: string | null) {
  // Before paint: a scroll event from the old place's shorter content must not be saved for it.
  useLayoutEffect(() => {
    if (!scroller || key === null) return;
    const map = saved();
    const target = map.get(key) ?? 0;
    const giveUpAt = performance.now() + SETTLE_MS;
    let frame = 0;
    let settling = true;
    const settle = () => {
      scroller.scrollTop = target;
      settling = Math.abs(scroller.scrollTop - target) > 1 && performance.now() < giveUpAt;
      if (settling) frame = requestAnimationFrame(settle);
    };
    settle();

    const onUser = () => {
      settling = false;
      cancelAnimationFrame(frame);
    };
    const onScroll = () => {
      if (settling) return;
      map.delete(key);
      map.set(key, scroller.scrollTop);
    };
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    scroller.addEventListener("scroll", onScroll, { passive: true });
    for (const type of gestures) scroller.addEventListener(type, onUser, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
      for (const type of gestures) scroller.removeEventListener(type, onUser);
    };
  }, [scroller, key]);
}
