// Lets the page around a player follow, and set, whether the player's controls are on screen.
// Render it inside the player skin, like PlayerSeek.
import { useEffect, useEffectEvent, useRef } from "react";
import { usePlayer } from "@videojs/react";

export interface TapControls {
  /** Start with the controls hidden instead of the player's own few seconds of showing them. */
  startHidden: boolean;
  /** Show or hide them whenever `nonce` changes (a tap that landed beside the player). */
  request: { show: boolean; nonce: number } | null;
  /** Called with whether the controls are on screen, at the start and on every change. Stable. */
  onVisibleChange: (visible: boolean) => void;
}

// The base `usePlayer` is untyped; describe the slice used. `toggleControls` answers with what is
// then on screen: a paused video keeps its controls.
interface ControlsStore {
  target: unknown;
  controlsVisible: boolean;
  toggleControls(show: boolean): boolean;
  subscribe(listener: () => void): () => void;
}

export function PlayerControls({ startHidden, request, onVisibleChange }: TapControls) {
  const store = usePlayer() as unknown as ControlsStore;
  const hideFirst = useRef(startHidden);
  const nonce = request?.nonce;
  // A request made before this player existed was meant for another one.
  const answered = useRef(nonce);

  useEffect(() => {
    let last: boolean | undefined;
    const sync = () => {
      // The actions need the video the store attaches to.
      if (!store.target) return;
      if (hideFirst.current) {
        hideFirst.current = false;
        store.toggleControls(false);
      }
      if (store.controlsVisible === last) return;
      last = store.controlsVisible;
      onVisibleChange(last);
    };
    sync();
    return store.subscribe(sync);
  }, [store, onVisibleChange]);

  // Only a new request (nonce) acts, not a new object or store identity.
  const answer = useEffectEvent((next: number | undefined) => {
    if (!request || next === answered.current) return;
    answered.current = next;
    onVisibleChange(store.toggleControls(request.show));
  });
  useEffect(() => answer(nonce), [nonce]);

  return null;
}
