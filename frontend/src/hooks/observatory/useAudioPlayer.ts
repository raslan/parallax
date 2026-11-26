import { createContext, useContext, useEffect, useState } from "react";
import { observatoryApi } from "@/lib/api/observatory";
import { AudioEngine, type Sink } from "@/lib/audio/engine";
import type { RepeatMode } from "@/lib/audio/prefs";
import type { ObsEntry } from "@/types/observatory";
import { useMediaFocus } from "./useMediaFocus";

export interface AudioPlayer {
  queue: ObsEntry[];
  current: ObsEntry | null;
  playing: boolean;
  /** Seconds, refreshed about four times a second; use `subscribe` for smooth drawing. */
  position: number;
  duration: number;
  speed: number;
  /** Percent, 100 (off) to 500. Resets when another file starts. */
  boost: number;
  repeat: RepeatMode;
  /** 0..100 */
  volume: number;
  /** True once the current file failed to load. */
  failed: boolean;
  playQueue: (entries: ObsEntry[], index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  skip: (seconds: number) => void;
  setSpeed: (speed: number) => void;
  setBoost: (percent: number) => void;
  setRepeat: (repeat: RepeatMode) => void;
  setVolume: (volume: number) => void;
  stop: () => void;
  /** Per-frame position and duration, for direct DOM writes (waveform playhead). */
  subscribe: (sink: Sink) => () => void;
  /** Scrub gestures hold playback so the playhead cannot run off the end mid-drag. */
  beginScrub: () => void;
  endScrub: () => void;
}

export const AudioPlayerContext = createContext<AudioPlayer | null>(null);

/** The one shared player: the dock and the Audio page read the same instance. */
export function useAudioPlayer(): AudioPlayer {
  const player = useContext(AudioPlayerContext);
  if (player === null) throw new Error("useAudioPlayer needs an AudioPlayerProvider");
  return player;
}

/** Builds the player state around one engine. Used by `AudioPlayerProvider` only. */
export function useAudioPlayerState(injected?: AudioEngine): AudioPlayer {
  const [engine] = useState(
    () => injected ?? new AudioEngine(undefined, undefined, observatoryApi.fileUrl),
  );
  const { claim, registerPause } = useMediaFocus();
  const [queue, setQueue] = useState<ObsEntry[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState(engine.speed);
  const [boost, setBoostState] = useState(engine.boost);
  const [repeat, setRepeatState] = useState(engine.repeat);
  const [volume, setVolumeState] = useState(engine.volume);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const offs = [
      engine.on("play", () => {
        setPlaying(true);
        claim("audio");
      }),
      engine.on("pause", () => {
        setPlaying(false);
      }),
      engine.on("ended", () => {
        setPlaying(false);
      }),
      engine.on("track", () => {
        setIndex(engine.index);
        setBoostState(engine.boost);
        setFailed(false);
      }),
      engine.on("error", () => {
        setFailed(true);
        setPlaying(false);
      }),
      engine.registerSink((pos, dur) => {
        setPosition((prev) => (Math.abs(prev - pos) >= 0.25 || pos === 0 ? pos : prev));
        setDuration(dur);
      }),
      registerPause("audio", () => {
        engine.pause();
      }),
    ];
    return () => {
      offs.forEach((off) => {
        off();
      });
      engine.dispose();
    };
  }, [engine, claim, registerPause]);

  return {
    queue,
    current: queue[index] ?? null,
    playing,
    position,
    duration,
    speed,
    boost,
    repeat,
    volume,
    failed,
    playQueue: (entries, start) => {
      setQueue(entries);
      engine.setQueue(
        entries.map((e) => e.relPath),
        start,
        true,
      );
    },
    toggle: () => {
      engine.toggle();
    },
    next: () => {
      engine.next();
    },
    prev: () => {
      engine.prev();
    },
    seek: (seconds) => {
      engine.seek(seconds);
    },
    skip: (seconds) => {
      engine.skip(seconds);
    },
    setSpeed: (value) => {
      engine.setSpeed(value);
      setSpeedState(engine.speed);
    },
    setBoost: (percent) => {
      engine.setBoost(percent);
      setBoostState(engine.boost);
    },
    setRepeat: (mode) => {
      engine.setRepeat(mode);
      setRepeatState(mode);
    },
    setVolume: (value) => {
      engine.setVolume(value);
      setVolumeState(engine.volume);
    },
    stop: () => {
      engine.clear();
      setQueue([]);
      setIndex(-1);
      setPlaying(false);
      setPosition(0);
      setDuration(0);
      setBoostState(engine.boost);
    },
    subscribe: (sink) => engine.registerSink(sink),
    beginScrub: () => {
      engine.beginScrub();
    },
    endScrub: () => {
      engine.endScrub();
    },
  };
}
