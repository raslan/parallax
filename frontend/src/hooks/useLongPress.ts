import { useEffect, useRef, type PointerEvent, type SyntheticEvent } from "react";

const HOLD_MS = 450;
const MOVED_PX = 10;

/**
 * A finger held still on an element. It replaces what a held finger does otherwise: the browser's
 * own menu, the element's context menu, and the click when the finger lifts. A mouse is left alone.
 * Without `onHold` the handlers do nothing.
 */
export function useLongPress(onHold: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const from = useRef({ x: 0, y: 0 });
  const held = useRef(false);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  if (!onHold) return {};
  return {
    onPointerDown: (e: PointerEvent) => {
      held.current = false;
      if (e.pointerType === "mouse") return;
      e.preventDefault(); // Radix's context menu skips its own long press; scrolling still works
      from.current = { x: e.clientX, y: e.clientY };
      stop();
      timer.current = setTimeout(() => {
        held.current = true;
        onHold();
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > MOVED_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (e: SyntheticEvent) => {
      if ((e.nativeEvent as globalThis.PointerEvent).pointerType === "touch") e.preventDefault();
    },
    onClickCapture: (e: SyntheticEvent) => {
      if (!held.current) return;
      held.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}
