/**
 * Elements that own the Space key themselves (press, toggle, type), and the volume and boost
 * sliders. The seek waveform is a slider too but marks itself `data-ob-wave`: Space plays there.
 */
const OWNS_SPACE =
  'button, a, input, select, textarea, summary, [role="slider"]:not([data-ob-wave])';

/** True for a Space press that should play or pause: never one aimed at a control that uses it. */
export function isPlayPauseKey(e: { key: string; target: EventTarget | null }): boolean {
  if (e.key !== " ") return false;
  return !(e.target instanceof Element && e.target.closest(OWNS_SPACE));
}
