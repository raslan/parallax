import { createContext, useContext, useEffect, useRef, useState } from "react";
import { observatoryApi } from "@/lib/api/observatory";
import { AudioEngine, type Sink } from "@/lib/audio/engine";
import { loadPrefs, type RepeatMode } from "@/lib/audio/prefs";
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

/**
 * Builds the player state around one engine. Used by `AudioPlayerProvider` only. Each mount builds
 * (and on unmount disposes) its own engine in an effect, so StrictMode's mount, cleanup, mount
 * never reuses a disposed one. An injected engine (tests) is used as is and left to its owner.
 */
export function useAudioPlayerState(injected?: AudioEngine): AudioPlayer {
  const engineRef = useRef<AudioEngine | null>(injected ?? null);
  // Child effects run before this one, so their subscriptions wait here until the engine exists.
  const sinksRef = useRef(new Set<Sink>());
  const { claim, registerPause } = useMediaFocus();
  const [initial] = useState(() => injected ?? loadPrefs());
  const [queue, setQueue] = useState<ObsEntry[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState(initial.speed);
  const [boost, setBoostState] = useState(100);
  const [repeat, setRepeatState] = useState(initial.repeat);
  const [volume, setVolumeState] = useState(initial.volume);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const engine = injected ?? new AudioEngine(undefined, undefined, observatoryApi.fileUrl);
    engineRef.current = engine;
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
        sinksRef.current.forEach((sink) => {
          sink(pos, dur);
        });
      }),
      registerPause("audio", () => {
        engine.pause();
      }),
    ];
    return () => {
      offs.forEach((off) => {
        off();
      });
      engineRef.current = injected ?? null;
      if (injected === undefined) engine.dispose();
    };
  }, [injected, claim, registerPause]);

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
      engineRef.current?.setQueue(
        entries.map((e) => e.relPath),
        start,
        true,
      );
    },
    toggle: () => {
      engineRef.current?.toggle();
    },
    next: () => {
      engineRef.current?.next();
    },
    prev: () => {
      engineRef.current?.prev();
    },
    seek: (seconds) => {
      engineRef.current?.seek(seconds);
    },
    skip: (seconds) => {
      engineRef.current?.skip(seconds);
    },
    setSpeed: (value) => {
      const engine = engineRef.current;
      if (engine === null) return;
      engine.setSpeed(value);
      setSpeedState(engine.speed);
    },
    setBoost: (percent) => {
      const engine = engineRef.current;
      if (engine === null) return;
      engine.setBoost(percent);
      setBoostState(engine.boost);
    },
    setRepeat: (mode) => {
      engineRef.current?.setRepeat(mode);
      setRepeatState(mode);
    },
    setVolume: (value) => {
      const engine = engineRef.current;
      if (engine === null) return;
      engine.setVolume(value);
      setVolumeState(engine.volume);
    },
    stop: () => {
      const engine = engineRef.current;
      engine?.clear();
      setQueue([]);
      setIndex(-1);
      setPlaying(false);
      setPosition(0);
      setDuration(0);
      setBoostState(engine?.boost ?? 100);
    },
    subscribe: (sink) => {
      sinksRef.current.add(sink);
      return () => {
        sinksRef.current.delete(sink);
      };
    },
    beginScrub: () => {
      engineRef.current?.beginScrub();
    },
    endScrub: () => {
      engineRef.current?.endScrub();
    },
  };
}
