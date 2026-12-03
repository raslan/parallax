import type { Sink } from "@/lib/audio/engine";
import type { RepeatMode } from "@/lib/audio/prefs";
import type { ObsEntry } from "@/types/observatory";

/** Everything the dock and the full-screen player show and can do, handed in as props. */
export interface PlayerView {
  entry: ObsEntry;
  /** 1024 buckets of 0-255, or null while pending or failed (a flat line is drawn). */
  peaks: number[] | null;
  playing: boolean;
  /** Seconds, about 4 times a second. */
  position: number;
  duration: number;
  /** Per-frame position for the waveform playhead. */
  subscribe: (sink: Sink) => () => void;
  speed: number;
  /** Percent, 100 to 500. */
  boost: number;
  repeat: RepeatMode;
  /** 0..100 */
  volume: number;
  /** False where the platform ignores the volume (iOS): no volume slider there. */
  volumeSettable: boolean;
  /** The file failed to load. */
  failed: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSkip: (seconds: number) => void;
  /** 0..1 of the duration. */
  onSeekFraction: (fraction: number) => void;
  onScrubStart: () => void;
  onScrubEnd: () => void;
  onCycleSpeed: () => void;
  onCycleRepeat: () => void;
  onVolume: (volume: number) => void;
  onBoost: (percent: number) => void;
  /** Stop for good: empty the queue and take the player away. */
  onStop: () => void;
}
