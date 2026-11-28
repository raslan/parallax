import { useContext } from "react";
import { AudioProgressContext, type AudioProgress } from "./useAudioPlayer";

/**
 * Position and duration in seconds, refreshed about four times a second. Only the dock, the
 * full-screen player and the playing row should read it: every reader re-renders on each tick.
 */
export function useAudioPosition(): AudioProgress {
  const progress = useContext(AudioProgressContext);
  if (progress === null) throw new Error("useAudioPosition needs an AudioPlayerProvider");
  return progress;
}
