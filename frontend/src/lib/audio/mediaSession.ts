import type { AudioEngine } from "./engine";

/** Seconds a lock screen skip moves when the system names none (the player's own skip). */
const SKIP_S = 5;

/**
 * Shows the engine's current file on the lock screen and control centre, and lets their buttons
 * drive the engine (the Media Session API). Returns the unbind, which empties the lock screen;
 * without the API it does nothing. The position is sent only when it jumps or its rate changes:
 * the system counts on from there itself, also while the page is asleep in the background.
 */
export function bindMediaSession(
  engine: AudioEngine,
  titleFor: (path: string) => string,
  session: MediaSession | undefined = navigator.mediaSession,
): () => void {
  if (!session) return () => {};

  const updatePosition = () => {
    const duration = engine.getDuration();
    // No state at all until the length is known: the last file's would be wrong.
    session.setPositionState?.(
      duration > 0
        ? {
            duration,
            position: Math.min(engine.getPosition(), duration),
            playbackRate: engine.speed,
          }
        : undefined,
    );
  };
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => engine.play()],
    ["pause", () => engine.pause()],
    ["previoustrack", () => engine.prev()],
    ["nexttrack", () => engine.next()],
    [
      "seekto",
      ({ seekTime }) => {
        if (seekTime !== undefined) engine.seek(seekTime);
      },
    ],
    ["seekbackward", ({ seekOffset }) => engine.skip(-(seekOffset ?? SKIP_S))],
    ["seekforward", ({ seekOffset }) => engine.skip(seekOffset ?? SKIP_S)],
  ];
  const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // This browser has no such action; the others still work.
    }
  };
  // Held only while something is queued: with nothing queued, media keys and a headset's pause
  // must reach whatever else the page is playing, such as a viewer video.
  const takeKeys = () => handlers.forEach(([action, handler]) => setHandler(action, handler));
  const empty = () => {
    handlers.forEach(([action]) => setHandler(action, null));
    session.metadata = null;
    session.playbackState = "none";
    session.setPositionState?.();
  };
  const setState = (state: MediaSessionPlaybackState) => {
    // A real element queues its pause event, so one can arrive after the queue was cleared.
    if (engine.currentPath === null) return;
    session.playbackState = state;
    updatePosition();
  };

  const offs = [
    engine.on("track", (path) => {
      if (path === undefined) return;
      takeKeys();
      session.metadata = new MediaMetadata({ title: titleFor(path) });
      session.setPositionState?.();
    }),
    engine.on("play", () => setState("playing")),
    engine.on("pause", () => setState("paused")),
    engine.on("ended", () => setState("paused")),
    engine.on("duration", updatePosition),
    engine.on("seeked", updatePosition),
    engine.on("rate", updatePosition),
    // The title stays, so previous and next can still move off the file that failed.
    engine.on("error", () => {
      session.playbackState = "paused";
      session.setPositionState?.();
    }),
    engine.on("clear", empty),
  ];

  return () => {
    offs.forEach((off) => off());
    empty();
  };
}
