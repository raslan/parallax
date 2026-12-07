import { MOTION_EASE, prefersReducedMotion } from "@/lib/flip";

/** How long the next file takes to slide in, in ms. */
export const SLIDE_MS = 220;

/**
 * Slide an element in for a step in Feed: from below for the next file (`direction` 1), from above
 * for the previous one (-1). Transform and opacity only; under reduced motion it is a plain fade.
 * Returns null when the browser has no Web Animations support (the file simply appears).
 */
export function slideIn(
  el: HTMLElement,
  direction: 1 | -1,
  duration: number = SLIDE_MS,
): Animation | null {
  if (typeof el.animate !== "function") return null;
  const frames: Keyframe[] = prefersReducedMotion()
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { transform: `translateY(${direction * 100}%)`, opacity: 0.6 },
        { transform: "none", opacity: 1 },
      ];
  return el.animate(frames, { duration, easing: MOTION_EASE, fill: "both" });
}
