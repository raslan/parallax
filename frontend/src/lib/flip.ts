type FlipOptions = {
  duration: number;
  /** Play from the element's place back to the rect (closing) instead of out of it (opening). */
  reverse?: boolean;
};

/** The curve the viewer's open, close and step motion all ease with. */
export const MOTION_EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

/** Whether the user asked the OS for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * FLIP an element to or from a rect (a thumbnail's box), animating transform and opacity only.
 * Under reduced motion, or with no rect, it is a plain fade. Returns the animation, or null when
 * the browser has no Web Animations support (the caller then just finishes at once).
 */
export function flipFrom(
  rect: DOMRect | null,
  el: HTMLElement,
  { duration, reverse = false }: FlipOptions,
): Animation | null {
  if (typeof el.animate !== "function") return null;
  const options: KeyframeAnimationOptions = {
    duration,
    easing: MOTION_EASE,
    fill: "both",
  };
  if (!rect || prefersReducedMotion()) {
    const frames: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
    return el.animate(reverse ? frames.reverse() : frames, options);
  }
  const last = el.getBoundingClientRect();
  const sx = last.width ? rect.width / last.width : 1;
  const sy = last.height ? rect.height / last.height : 1;
  const from = `translate(${rect.left - last.left}px, ${rect.top - last.top}px) scale(${sx}, ${sy})`;
  const frames: Keyframe[] = [
    { transform: from, transformOrigin: "top left", opacity: 0.6 },
    { transform: "none", transformOrigin: "top left", opacity: 1 },
  ];
  return el.animate(reverse ? frames.reverse() : frames, options);
}
