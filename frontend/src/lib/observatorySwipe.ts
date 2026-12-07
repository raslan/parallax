/** How far a finger must travel along an axis to count as a swipe, in px. */
const SWIPE_PX = 50;

/**
 * Whether a finger that went down at `from` and is now at `to` swiped along `axis`, and which
 * way: 1 for a move left (x) or up (y), which steps to the next file; -1 for right or down; 0
 * when it is not a swipe (too short, or not clearly along that axis).
 */
export function swipeStep(
  from: { x: number; y: number },
  to: { clientX: number; clientY: number },
  axis: "x" | "y",
): -1 | 0 | 1 {
  const along = axis === "x" ? to.clientX - from.x : to.clientY - from.y;
  const across = axis === "x" ? to.clientY - from.y : to.clientX - from.x;
  if (Math.abs(along) < SWIPE_PX || Math.abs(along) <= 1.5 * Math.abs(across)) return 0;
  return along < 0 ? 1 : -1;
}
