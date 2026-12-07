import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { slideIn } from "@/lib/slide";

/** Targets that keep their arrow keys: a text box, a slider (seek, volume) or a menu. */
const OWN_ARROWS = "input, [role='slider'], [role^='menu']";

/**
 * What makes the viewer's Feed variant step: ArrowDown and ArrowUp go to the next and previous
 * file, and the media panel slides in whenever the open file changes. The keys are taken in the
 * capture phase before the video player, which would otherwise use them for its volume; a held key
 * moves one file, and nothing moves past either end. Does nothing while `enabled` is false.
 */
export function useFeedStep({
  enabled,
  index,
  file,
  count,
  panel,
  go,
}: {
  enabled: boolean;
  index: number;
  /** The open file's identity (its path): the panel slides when this changes. */
  file: string;
  count: number;
  panel: RefObject<HTMLElement | null>;
  go: (to: number) => void;
}): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step === 0) return;
      const t = e.target;
      if (t instanceof HTMLElement && t.closest(OWN_ARROWS)) return;
      e.preventDefault();
      e.stopPropagation();
      const to = index + step;
      if (e.repeat || to < 0 || to >= count) return;
      go(to);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [enabled, index, count, go]);

  // The slide follows the file, not the index: a list that changes under the open file moves its
  // index without a step.
  const shown = useRef({ file, index });
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { file, index };
    if (!enabled || was.file === file || !panel.current) return;
    slideIn(panel.current, index > was.index ? 1 : -1);
  }, [enabled, file, index, panel]);
}
