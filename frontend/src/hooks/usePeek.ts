import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";

const OPEN_MS = 150;
const CLOSE_MS = 120;

/**
 * Whether something narrow is opened for a look: while the mouse rests on it, or the keyboard is
 * in it. Passing over it on the way to something else does not open it, and a finger never does.
 */
export function usePeek() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const after = (ms: number, next: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    open,
    /** Closes it now; it opens again the next time the mouse comes to it. */
    close: () => {
      clearTimeout(timer.current);
      setOpen(false);
    },
    handlers: {
      onPointerEnter: (e: PointerEvent) => {
        if (e.pointerType === "mouse") after(OPEN_MS, true);
      },
      onPointerLeave: () => after(CLOSE_MS, false),
      onFocus: (e: FocusEvent) => {
        if (e.target.matches(":focus-visible")) after(0, true);
      },
      onBlur: (e: FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget)) after(CLOSE_MS, false);
      },
    },
  };
}
