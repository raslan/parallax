import { setAudioSessionType } from "./platform";
import {
  BOOST_MIN,
  SPEEDS,
  clampBoost,
  loadPrefs,
  savePrefs,
  type AudioPrefs,
  type RepeatMode,
} from "./prefs";

export type EngineEvent =
  "play" | "pause" | "ended" | "error" | "duration" | "seeked" | "track" | "rate" | "clear";
export type Sink = (position: number, duration: number) => void;

/** Seconds kept before the end when seeking, so a seek can never itself end (and advance) the track. */
export const SEEK_TAIL = 1;

/** Past this many seconds, "previous" restarts the track instead of going back. */
const PREV_RESTART = 3;

/**
 * The app's single audio element, plus the queue it plays. Components subscribe to `registerSink`
 * (60fps position and duration, for direct DOM writes) and named events; they never read the
 * element themselves. Speed, repeat and volume persist (see prefs.ts); boost never does.
 */
export class AudioEngine {
  private audio: HTMLAudioElement;
  private prefs: AudioPrefs;
  private sinks = new Set<Sink>();
  private listeners = new Map<EngineEvent, Set<(path?: string) => void>>();
  private raf = 0;
  private domListeners: [string, () => void][] = [];
  /** Non-null while a scrub gesture is active; holds whether to resume after. */
  private scrubResume: boolean | null = null;
  /** Web Audio chain used only for boosts above 100%; built on first need (see setBoost). */
  private boostGraph: { ctx: AudioContext; gain: GainNode } | null = null;
  private queue: string[] = [];
  currentPath: string | null = null;
  index = -1;
  /** Boost in percent, 100 (off) to 500. */
  boost = BOOST_MIN;

  constructor(
    audio?: HTMLAudioElement,
    private makeContext: (() => AudioContext) | null = typeof AudioContext === "undefined"
      ? null
      : () => new AudioContext(),
    private urlFor: (path: string) => string = (path) => path,
  ) {
    this.audio = audio ?? new Audio();
    this.audio.preservesPitch = true;
    this.prefs = loadPrefs();
    this.applyRate();
    this.audio.volume = this.prefs.volume / 100;
    this.listen("play", () => {
      this.startLoop();
      this.emit("play");
    });
    this.listen("pause", () => {
      this.stopLoop();
      // A scrub pauses internally; the UI should keep showing "playing".
      if (this.scrubResume === null) this.emit("pause");
    });
    this.listen("ended", () => {
      this.stopLoop();
      this.pushSinks(); // the loop's last frame is short of the end
      // Never auto-advance because of where a drag happened to land.
      if (this.scrubResume === null) this.onEnded();
    });
    // Duration is known now, even if nothing is playing; a browser may also correct it later
    // (a paused or hidden page has no frame loop to notice).
    const onDuration = () => {
      this.pushSinks();
      this.emit("duration");
    };
    this.listen("loadedmetadata", onDuration);
    this.listen("durationchange", onDuration);
    this.listen("seeked", () => this.emit("seeked"));
    // One listener for the element's lifetime. A newer load() cancels the older
    // load's pending events, so an error here always belongs to `currentPath`.
    this.listen("error", () => {
      if (this.currentPath !== null) this.emit("error", this.currentPath);
    });
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  /**
   * iOS Safari leaves an AudioContext "interrupted" once the page has been away (another tab or
   * app, a locked screen) until it is resumed, and a boosted element is silent without it.
   */
  private onVisibilityChange = (): void => {
    if (document.visibilityState === "visible" && !this.audio.paused) this.resumeContext();
  };

  private listen(type: string, fn: () => void): void {
    this.audio.addEventListener(type, fn);
    this.domListeners.push([type, fn]);
  }

  get speed(): number {
    return this.prefs.speed;
  }

  get repeat(): RepeatMode {
    return this.prefs.repeat;
  }

  /** 0..100 */
  get volume(): number {
    return this.prefs.volume;
  }

  get paused(): boolean {
    return this.audio.paused;
  }

  /** Replace the queue and start at `index`. */
  setQueue(paths: string[], index: number, autoplay: boolean): void {
    this.queue = [...paths];
    if (this.queue.length === 0) {
      this.index = -1;
      return;
    }
    this.goTo(Math.min(Math.max(0, index), this.queue.length - 1), autoplay);
  }

  /** Empty the queue and stop. */
  clear(): void {
    this.queue = [];
    this.index = -1;
    this.currentPath = null; // before the src reset: the "empty src" error it raises isn't a failure
    this.scrubResume = null;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    setAudioSessionType("auto");
    this.pushSinks();
    this.emit("clear");
  }

  /** Next entry; at the end it wraps only under repeat "queue". Returns false when there is none. */
  next(): boolean {
    if (this.queue.length === 0) return false;
    const last = this.index >= this.queue.length - 1;
    if (last && this.prefs.repeat !== "queue") return false;
    this.goTo(last ? 0 : this.index + 1, !this.audio.paused);
    return true;
  }

  /** The entry `next()` would move to, or null when there is none besides the playing one. */
  upcoming(): string | null {
    const after = this.queue[this.index + 1];
    const next = after ?? (this.prefs.repeat === "queue" ? this.queue[0] : undefined);
    return this.index < 0 || next === undefined || next === this.currentPath ? null : next;
  }

  /** Restart the track when past a few seconds, else step back (wrapping under repeat "queue"). */
  prev(): void {
    if (this.queue.length === 0) return;
    const first = this.index <= 0;
    if (this.audio.currentTime > PREV_RESTART || (first && this.prefs.repeat !== "queue")) {
      this.seek(0);
      return;
    }
    this.goTo(first ? this.queue.length - 1 : this.index - 1, !this.audio.paused);
  }

  /** Load (and optionally autoplay) one file, outside any queue position. */
  load(path: string, autoplay: boolean): void {
    // A different file never inherits a loud boost.
    if (path !== this.currentPath && this.boost > BOOST_MIN) this.setBoost(BOOST_MIN);
    this.scrubResume = null;
    this.currentPath = path;
    this.audio.src = this.urlFor(path);
    this.pushSinks(); // new file: position is back at 0, duration unknown
    this.emit("track", path);
    if (autoplay) this.tryPlay();
  }

  play(): void {
    this.tryPlay();
  }

  pause(): void {
    this.audio.pause();
  }

  toggle(): void {
    if (this.audio.paused) this.play();
    else this.pause();
  }

  /** Seek, staying short of the very end (see SEEK_TAIL). Also moves the playhead while paused. */
  seek(t: number): void {
    // currentTime throws on NaN/Infinity (e.g. a pointer position computed against a 0-width bar).
    if (!Number.isFinite(t)) return;
    const d = this.audio.duration;
    const max = Number.isFinite(d) && d > 0 ? Math.max(0, d - SEEK_TAIL) : Number.POSITIVE_INFINITY;
    this.audio.currentTime = Math.min(Math.max(0, t), max);
    this.pushSinks(); // the rAF loop is stopped while paused
  }

  /** Skip by seconds (the UI uses -5 and +5), clamped to [0, duration - SEEK_TAIL]: never onto the end. */
  skip(seconds: number): void {
    this.seek(this.audio.currentTime + seconds);
  }

  /** Start a drag-scrub: hold playback so the playhead can't run off the end mid-drag. */
  beginScrub(): void {
    if (this.scrubResume !== null) return;
    this.scrubResume = !this.audio.paused;
    if (this.scrubResume) this.audio.pause();
  }

  endScrub(): void {
    const resume = this.scrubResume;
    this.scrubResume = null;
    if (resume) this.play();
  }

  /** One of SPEEDS; anything else is ignored. */
  setSpeed(speed: number): void {
    if (!SPEEDS.some((s) => s === speed)) return;
    this.prefs = { ...this.prefs, speed };
    this.applyRate();
    savePrefs(this.prefs);
    this.emit("rate");
  }

  setRepeat(repeat: RepeatMode): void {
    this.prefs = { ...this.prefs, repeat };
    savePrefs(this.prefs);
  }

  /** 0..100 */
  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    const v = Math.min(100, Math.max(0, Math.round(volume)));
    this.prefs = { ...this.prefs, volume: v };
    this.audio.volume = v / 100;
    savePrefs(this.prefs);
  }

  /**
   * Amplify beyond the element's 100% ceiling: `percent` (100 = off, step 10, up to 500) is applied
   * on top of `setVolume`, then run through a limiter so boosted peaks soften instead of clipping.
   * Routing an element into Web Audio is permanent, so the graph is only built once a boost is
   * first asked for. Returns false when the browser can't boost (no Web Audio).
   */
  setBoost(percent: number): boolean {
    const p = clampBoost(percent);
    if (this.boostGraph === null) {
      if (p === BOOST_MIN) {
        this.boost = p;
        return true;
      }
      if (this.makeContext === null) return false;
      this.boostGraph = this.buildBoostGraph(this.makeContext());
    }
    this.boost = p;
    // Once built, the graph (and its limiter) stays in the chain even at 100%: the element cannot be
    // detached from Web Audio, so "off" only sets the gain back to 1.
    this.boostGraph.gain.gain.value = p / 100;
    this.resumeContext();
    return true;
  }

  getPosition(): number {
    return this.audio.currentTime;
  }

  getDuration(): number {
    const d = this.audio.duration;
    return Number.isFinite(d) ? d : 0;
  }

  registerSink(fn: Sink): () => void {
    this.sinks.add(fn);
    return () => {
      this.sinks.delete(fn);
    };
  }

  on(event: EngineEvent, fn: (path?: string) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }

  /**
   * Full teardown: the engine is unusable afterwards (build a new one). The element's own listeners
   * go first so the pause/reset below raises nothing, and the AudioContext is closed because
   * browsers cap how many may be open.
   */
  dispose(): void {
    this.stopLoop();
    this.currentPath = null;
    this.domListeners.forEach(([type, fn]) => {
      this.audio.removeEventListener(type, fn);
    });
    this.domListeners = [];
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    setAudioSessionType("auto");
    void this.boostGraph?.ctx.close().catch(() => {
      // already closed
    });
    this.boostGraph = null;
    this.sinks.clear();
    this.listeners.clear();
  }

  private goTo(index: number, autoplay: boolean): void {
    this.index = index;
    this.load(this.queue[index]!, autoplay);
  }

  /** The track played out: restart it, move on, wrap, or stop, per the repeat mode. */
  private onEnded(): void {
    if (this.prefs.repeat === "one") {
      this.audio.currentTime = 0;
      this.pushSinks();
      this.tryPlay();
      return;
    }
    const hasNext = this.index >= 0 && this.index < this.queue.length - 1;
    if (hasNext || (this.prefs.repeat === "queue" && this.queue.length > 0)) {
      this.goTo(hasNext ? this.index + 1 : 0, true);
      return;
    }
    this.emit("ended");
  }

  /**
   * Browsers reset `playbackRate` to `defaultPlaybackRate` whenever a new src loads, so set both or
   * the speed silently reverts on the next file.
   */
  private applyRate(): void {
    this.audio.defaultPlaybackRate = this.prefs.speed;
    this.audio.playbackRate = this.prefs.speed;
  }

  /** element -> gain -> limiter -> speakers. A bare compressor with a hard knee and high ratio acts as the limiter. */
  private buildBoostGraph(ctx: AudioContext): { ctx: AudioContext; gain: GainNode } {
    const gain = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    ctx
      .createMediaElementSource(this.audio)
      .connect(gain)
      .connect(limiter)
      .connect(ctx.destination);
    return { ctx, gain };
  }

  /** A context made before any user gesture starts suspended, and a suspended one outputs silence. */
  private resumeContext(): void {
    void this.boostGraph?.ctx.resume().catch(() => {
      // Still blocked by the autoplay policy; the next play() (a gesture) tries again.
    });
  }

  /** play() rejects when blocked (autoplay policy) or interrupted; the former must not leave the UI "playing". */
  private tryPlay(): void {
    setAudioSessionType("playback");
    this.resumeContext();
    void this.audio.play().catch(() => {
      if (this.audio.paused) this.emit("pause");
    });
  }

  private emit(event: EngineEvent, path?: string): void {
    this.listeners.get(event)?.forEach((fn) => {
      fn(path);
    });
  }

  private pushSinks(): void {
    this.sinks.forEach((fn) => {
      fn(this.audio.currentTime, this.getDuration());
    });
  }

  private startLoop(): void {
    if (this.raf !== 0) return;
    const tick = (): void => {
      this.raf = 0;
      this.pushSinks();
      if (!this.audio.paused) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.raf !== 0) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }
}
