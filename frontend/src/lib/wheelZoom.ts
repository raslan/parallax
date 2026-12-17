export const MAX_ZOOM = 6;

/** About 10% per mouse notch (delta 100). */
const NOTCH_RATE = 0.001;
/** A trackpad pinch arrives as Ctrl+wheel with small deltas; this follows the fingers. */
const PINCH_RATE = 0.01;
const PINCH_MAX_DELTA = 50;
const LINE_PX = 100 / 3;

/** The zoom after one wheel event: the same feel for photos and video. */
export function wheelZoom(
  scale: number,
  e: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">,
): number {
  const delta = e.deltaY * (e.deltaMode === 1 ? LINE_PX : 1);
  const rate = e.ctrlKey && Math.abs(delta) < PINCH_MAX_DELTA ? PINCH_RATE : NOTCH_RATE;
  const next = Math.min(MAX_ZOOM, scale * Math.exp(-delta * rate));
  // Rounding can leave 1.0000001 behind, which would still count as zoomed.
  return next < 1.001 ? 1 : next;
}
