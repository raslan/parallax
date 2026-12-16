import { useEffect, useEffectEvent, type RefObject } from "react";
import { isPlayPauseKey } from "@/lib/audio/keys";

/** Space anywhere inside `ref` plays or pauses, unless it is aimed at a control that uses it. */
export function usePlayPauseKey(ref: RefObject<HTMLElement | null>, toggle: () => void) {
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (!isPlayPauseKey(e)) return;
    e.preventDefault();
    // Holding Space repeats keydown: toggle once.
    if (!e.repeat) toggle();
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    el.addEventListener("keydown", listener);
    return () => el.removeEventListener("keydown", listener);
  }, [ref]);
}
