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
  removeEventListener: (t: string, fn: () => void) => void;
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
    removeEventListener(t, fn) {
      listeners.get(t)?.delete(fn);
    },
    removeAttribute() {},
    load() {},
  };
  return a;
}

/** Test-only stand-in for MediaMetadata (jsdom has no Media Session API). */
export class FakeMediaMetadata {
  title: string;
  constructor({ title = "" }: { title?: string } = {}) {
    this.title = title;
  }
}

/**
 * Test-only stand-in for `navigator.mediaSession`: records the handlers and the position, and
 * `act` presses a lock screen control. An action named in `refused` throws, as an unsupported one
 * does in a browser.
 */
export function fakeMediaSession(refused: MediaSessionAction[] = []) {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  const session = {
    metadata: null as FakeMediaMetadata | null,
    playbackState: "none" as MediaSessionPlaybackState,
    position: null as MediaPositionState | null,
    handlers,
    setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
      if (refused.includes(action)) throw new TypeError(`unsupported action ${action}`);
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
    },
    setPositionState(state?: MediaPositionState) {
      session.position = state ?? null;
    },
    act(action: MediaSessionAction, details: Omit<MediaSessionActionDetails, "action"> = {}) {
      handlers.get(action)?.({ ...details, action });
    },
  };
  return session;
}

/** Test-only stand-in for AudioContext: records the node chain, resumes and closes. */
export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  destination = { name: "destination" };
  gain = { gain: { value: 1 } };
  limiter = {
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
  };
  chain: string[] = [];
  resumes = 0;
  closed = false;
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  createMediaElementSource() {
    return this.node("source");
  }
  createGain() {
    return { ...this.node("gain"), gain: this.gain.gain };
  }
  createDynamicsCompressor() {
    return { ...this.node("limiter"), ...this.limiter };
  }
  resume() {
    this.resumes++;
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
  private node(name: string) {
    return {
      name,
      connect: (to: { name?: string }) => {
        this.chain.push(`${name}->${to.name ?? "?"}`);
        return to;
      },
    };
  }
}
