import { useCallback, useState } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { TapControls } from "@/components/PlayerControls";

/**
 * Whether the viewer's controls over the media (the arrows and a video's own controls) are on
 * screen. With a mouse the arrows always are and the player runs its controls itself. On a touch
 * screen only the media shows until a tap, and over a video the arrows follow the player's
 * controls, which hide themselves while it plays.
 *
 * An arrow being pressed stays: a phone reports the "mouse" leaving the player between the finger
 * lifting and the click, the player hides its controls, and the click would fall through to the
 * video.
 */
export function useViewerOverlay() {
  const touch = useMediaQuery("(pointer: coarse)");
  const [shown, setShown] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [request, setRequest] = useState<TapControls["request"]>(null);

  /** Show or hide, the player's controls included. */
  const show = useCallback((next: boolean) => {
    setShown(next);
    setRequest((last) => ({ show: next, nonce: (last?.nonce ?? 0) + 1 }));
  }, []);

  return {
    touch,
    shown,
    hidden: touch && !shown && !pressing,
    show,
    /** Whether the press now on screen is on an arrow. */
    setPressing,
    /** For the video player; undefined with a mouse, which leaves it as it is. */
    tapControls: touch ? { startHidden: !shown, request, onVisibleChange: setShown } : undefined,
  };
}
