type Kind = "video" | "audio";

const pausers: Record<Kind, Set<() => void>> = { video: new Set(), audio: new Set() };

function claim(kind: Kind) {
  const other: Kind = kind === "video" ? "audio" : "video";
  pausers[other].forEach((pause) => pause());
}

function registerPause(kind: Kind, pause: () => void): () => void {
  pausers[kind].add(pause);
  return () => {
    pausers[kind].delete(pause);
  };
}

/**
 * Only one kind of media plays at a time. `claim(kind)` pauses the other kind's registered
 * players; each engine registers its own pause with `registerPause` (returns the unregister).
 */
export function useMediaFocus() {
  return { claim, registerPause };
}
