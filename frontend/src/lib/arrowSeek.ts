/** Seconds an arrow seeks in a video player (audio's waveform uses the same step). */
export const KEY_SEEK_S = 5;
const EDGE_S = 0.5;
export const SEEK_BAR = ".media-time-slider-thumb";
// Controls that keep their own arrows. The seek bar is left out of the slider rule: its own 1 s
// step would otherwise beat ours.
export const OWN_ARROWS = `input, select, textarea, a[href], [role='slider']:not(${SEEK_BAR}), [role^='menu']`;

/**
 * The arrow keys of a video player: Left and Right seek `KEY_SEEK_S` seconds, where Video.js
 * would seek 1 s or 10 s. Call it from a capture-phase keydown listener, so Video.js never also
 * seeks. `playerSelector` marks the element that wraps the player; the key counts anywhere in
 * the dialog around it, or with nothing focused, except on a control with arrows of its own.
 *
 * At a playback edge the arrow pauses, then calls `onEdge(step, repeat)` (a viewer steps to the
 * next file); without `onEdge` the seek just stops at the edge. Returns whether the key was used.
 */
export function seekWithArrows(
  e: KeyboardEvent,
  playerSelector: string,
  onEdge?: (step: 1 | -1, repeat: boolean) => void,
): boolean {
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  const t = e.target;
  if (step === 0 || !(t instanceof HTMLElement) || t.closest(OWN_ARROWS)) return false;
  const player = document.querySelector(playerSelector);
  const scope = player?.closest("[role='dialog']") ?? player;
  if (t !== document.body && !scope?.contains(t)) return false;
  const media = player?.querySelector<HTMLMediaElement>("video, audio");
  if (!media || !(media.duration > 0)) return false;
  e.preventDefault();
  e.stopPropagation();
  const atEdge =
    step === 1 ? media.currentTime >= media.duration - EDGE_S : media.currentTime <= EDGE_S;
  if (atEdge && onEdge) {
    if (!media.paused) media.pause();
    else onEdge(step, e.repeat);
  } else {
    media.currentTime = Math.min(
      media.duration,
      Math.max(0, media.currentTime + step * KEY_SEEK_S),
    );
  }
  return true;
}
