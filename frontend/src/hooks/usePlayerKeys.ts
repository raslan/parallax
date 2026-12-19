import { useEffect, type RefObject } from "react";
import { SEEK_BAR } from "@/lib/arrowSeek";

const OWN_KEYS = "input, textarea, select, [contenteditable], [role^='menu'], [role='slider']";
/** Keys the seek bar would otherwise take or swallow; they mean what they mean in the player. */
const NOT_THE_SEEK_BARS = new Set([" ", "ArrowUp", "ArrowDown"]);

/** A key aimed at nothing that uses it: not the player, a text box, a menu or a pressed button. */
function isUnclaimed(t: HTMLElement, key: string, player: Element, viewer: Element): boolean {
  if (player.contains(t) || (t !== document.body && !viewer.contains(t))) return false;
  if (t.closest(OWN_KEYS)) return false;
  return !((key === " " || key === "Enter") && t.closest("button, a, summary"));
}

/**
 * The Video.js skin hears its hotkeys only from inside its own container, so this hands it the
 * keys pressed elsewhere in the viewer or dialog `ref`, or with nothing focused.
 */
export function usePlayerKeys(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Tab" || e.key === "Escape") return;
      const viewer = ref.current;
      const player = viewer?.querySelector<HTMLElement>(".media-container");
      const t = e.target;
      if (!viewer || !player || !(t instanceof HTMLElement)) return;
      const onSeekBar = t.matches(SEEK_BAR) && NOT_THE_SEEK_BARS.has(e.key);
      if (!onSeekBar && !isUnclaimed(t, e.key, player, viewer)) return;
      const { key, code, shiftKey, repeat } = e;
      const copy = new KeyboardEvent("keydown", {
        key,
        code,
        shiftKey,
        repeat,
        bubbles: true,
        cancelable: true,
      });
      if (!player.dispatchEvent(copy)) e.preventDefault();
      if (onSeekBar) e.stopPropagation();
    };
    // On body: after the capture listeners on document, before the focused control.
    document.body.addEventListener("keydown", onKey, true);
    return () => document.body.removeEventListener("keydown", onKey, true);
  }, [ref]);
}
