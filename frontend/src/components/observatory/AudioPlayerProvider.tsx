import type { ReactNode } from "react";
import {
  AudioPlayerContext,
  AudioProgressContext,
  useAudioPlayerState,
} from "@/hooks/observatory/useAudioPlayer";
import type { AudioEngine } from "@/lib/audio/engine";

/** Owns the single audio engine for the Observatory shell, so playback survives page changes. */
export function AudioPlayerProvider({
  children,
  engine,
}: {
  children: ReactNode;
  engine?: AudioEngine;
}) {
  const { player, progress } = useAudioPlayerState(engine);
  return (
    <AudioPlayerContext.Provider value={player}>
      <AudioProgressContext.Provider value={progress}>{children}</AudioProgressContext.Provider>
    </AudioPlayerContext.Provider>
  );
}
