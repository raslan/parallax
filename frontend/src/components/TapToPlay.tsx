// A touch tap on the picture plays a paused video. Render it inside the player skin.
import { useEffect, useRef } from "react";
import { usePlayer, useTapGesture } from "@videojs/react";

/** A press that moved this far is a drag, which the player still reports as a tap. */
const STILL_PX = 8;

// The base `usePlayer` is untyped; describe the slice used.
interface TapStore {
  paused: boolean;
  controlsVisible: boolean;
  play(): Promise<void>;
  toggleControls(show: boolean): boolean;
}

export function TapToPlay() {
  const store = usePlayer() as unknown as TapStore;
  const down = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      down.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);

  // A region binding replaces the skin's own touch tap, so showing the controls is done here too.
  useTapGesture(
    (e) => {
      if (!store.paused) store.toggleControls(!store.controlsVisible);
      else if (Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) <= STILL_PX)
        void store.play().catch(() => undefined);
    },
    { pointer: "touch", region: "center" },
  );
  return null;
}
