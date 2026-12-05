import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { observatoryApi } from "@/lib/api/observatory";
import { fileUrl } from "@/lib/observatoryMedia";
import { AudioEngine, type Sink } from "@/lib/audio/engine";
import { bindMediaSession } from "@/lib/audio/mediaSession";
import { loadPrefs, type RepeatMode } from "@/lib/audio/prefs";
import type { ObsEntry } from "@/types/observatory";
import { useMediaFocus } from "./useMediaFocus";

type Actions = Pick<
  AudioPlayer,
  | "playQueue"
  | "toggle"
  | "next"
  | "prev"
  | "seek"
  | "skip"
  | "setSpeed"
  | "setBoost"
  | "setRepeat"
  | "setVolume"
  | "stop"
  | "subscribe"
  | "beginScrub"
  | "endScrub"
>;

export interface AudioPlayer {
  queue: ObsEntry[];
  /** The library the queue plays from: it keeps playing after another library is chosen. Null with no queue. */
  queueRootId: number | null;
  current: ObsEntry | null;
  playing: boolean;
  speed: number;
  /** Percent, 100 (off) to 500. Resets when another file starts. */
  boost: number;
  repeat: RepeatMode;
  /** 0..100 */
  volume: number;
  /** True once the current file failed to load. */
  failed: boolean;
  playQueue: (entries: ObsEntry[], index: number, rootId: number) => void;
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

/** The fast-changing part, kept out of `AudioPlayer` so list rows and the shell never re-render on it. */
export interface AudioProgress {
  /** Seconds, refreshed about four times a second; use `subscribe` for smooth drawing. */
  position: number;
  duration: number;
}

export const AudioPlayerContext = createContext<AudioPlayer | null>(null);
export const AudioProgressContext = createContext<AudioProgress | null>(null);

/**
 * The one shared player: the dock and the Audio page read the same instance. Its value changes
 * only when the queue, current file, play state or settings do, never on a position tick.
 */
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
export function useAudioPlayerState(injected?: AudioEngine): {
  player: AudioPlayer;
  progress: AudioProgress;
} {
  const engineRef = useRef<AudioEngine | null>(injected ?? null);
  // Child effects run before this one, so their subscriptions wait here until the engine exists.
  const sinksRef = useRef(new Set<Sink>());
  /** The latest position and duration pushed by the engine, replayed to a new subscriber. */
  const lastRef = useRef<[number, number]>([0, 0]);
  const { claim, registerPause } = useMediaFocus();
  const [initial] = useState(() => injected ?? loadPrefs());
  const [queue, setQueue] = useState<ObsEntry[]>([]);
  const [queueRootId, setQueueRootId] = useState<number | null>(null);
  const queueRootRef = useRef<number | null>(null);
  /** The queue as the lock screen reads it: set before the engine announces its first track. */
  const queueRef = useRef<ObsEntry[]>([]);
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
    const engine =
      injected ??
      new AudioEngine(undefined, undefined, (path) => {
        const rootId = queueRootRef.current;
        // No queue means no library: never build a URL from a bare path.
        return rootId === null ? "" : fileUrl(path, rootId);
      });
    engineRef.current = engine;
    const offs = [
      bindMediaSession(
        engine,
        (path) => queueRef.current.find((e) => e.relPath === path)?.name ?? path,
      ),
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
        const after = engine.upcoming();
        const rootId = queueRootRef.current;
        if (after !== null && rootId !== null) {
          // Only a head start: if it fails, playing that entry says so itself.
          observatoryApi.prepareFile(after, rootId).catch(() => {});
        }
      }),
      engine.on("error", () => {
        setFailed(true);
        setPlaying(false);
      }),
      engine.registerSink((pos, dur) => {
        setPosition((prev) => (Math.abs(prev - pos) >= 0.25 || pos === 0 ? pos : prev));
        setDuration(dur);
        lastRef.current = [pos, dur];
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

  // Every action only touches the engine ref and state setters, so one stable set serves all renders.
  const actions = useMemo<Actions>(
    () => ({
      playQueue: (entries, start, rootId) => {
        queueRootRef.current = rootId;
        queueRef.current = entries;
        setQueueRootId(rootId);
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
        queueRootRef.current = null;
        setQueueRootId(null);
        setQueue([]);
        setIndex(-1);
        setPlaying(false);
        setPosition(0);
        setDuration(0);
        setBoostState(engine?.boost ?? 100);
      },
      subscribe: (sink) => {
        sinksRef.current.add(sink);
        // The engine only pushes while playing or seeking: a sink that arrives while paused
        // (a row scrolled back into view) would otherwise draw nothing until the next push.
        sink(...lastRef.current);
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
    }),
    [],
  );

  const player = useMemo<AudioPlayer>(
    () => ({
      ...actions,
      queue,
      queueRootId,
      current: queue[index] ?? null,
      playing,
      speed,
      boost,
      repeat,
      volume,
      failed,
    }),
    [actions, queue, queueRootId, index, playing, speed, boost, repeat, volume, failed],
  );
  const progress = useMemo(() => ({ position, duration }), [position, duration]);
  return { player, progress };
}
