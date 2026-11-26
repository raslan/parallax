/** Test-only stand-in for HTMLAudioElement (jsdom does not implement media playback). */
export interface FakeAudio {
  src: string;
  paused: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  defaultPlaybackRate: number;
  volume: number;
  preservesPitch: boolean;
  error: { code: number } | null;
  listeners: Map<string, Set<() => void>>;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (t: string, fn: () => void) => void;
  removeAttribute: (t: string) => void;
  load: () => void;
  fire: (t: string) => void;
}

export function fakeAudio(): FakeAudio {
  const listeners = new Map<string, Set<() => void>>();
  const a: FakeAudio = {
    src: "",
    paused: true,
    currentTime: 0,
    duration: Number.NaN,
    playbackRate: 1,
    defaultPlaybackRate: 1,
    volume: 1,
    preservesPitch: false,
    error: null,
    listeners,
    fire(t) {
      listeners.get(t)?.forEach((fn) => {
        fn();
      });
    },
    play() {
      a.paused = false;
      a.fire("play");
      return Promise.resolve();
    },
    pause() {
      a.paused = true;
      a.fire("pause");
    },
    addEventListener(t, fn) {
      const set = listeners.get(t) ?? new Set();
      set.add(fn);
      listeners.set(t, set);
    },
    removeAttribute() {},
    load() {},
  };
  return a;
}
