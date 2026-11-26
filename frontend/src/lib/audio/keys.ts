/** Elements that own the Space key themselves (press, toggle, type). */
const OWNS_SPACE = "button, a, input, select, textarea, summary";

/** True for a Space press that should play or pause: never one aimed at a control that uses it. */
export function isPlayPauseKey(e: { key: string; target: EventTarget | null }): boolean {
  if (e.key !== " ") return false;
  return !(e.target instanceof Element && e.target.closest(OWNS_SPACE));
}
