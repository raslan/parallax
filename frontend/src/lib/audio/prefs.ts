/** localStorage key for Observatory's audio preferences (separate from Parallax's own volume key). */
export const AUDIO_PREFS_KEY = "observatory-audio";

/** Volume boost, in percent: 100 is off. Not stored: it resets when a different file starts. */
export const BOOST_MIN = 100;
export const BOOST_MAX = 500;
export const BOOST_STEP = 10;

export const clampBoost = (v: number): number =>
  Number.isFinite(v)
    ? Math.min(BOOST_MAX, Math.max(BOOST_MIN, Math.round(v / BOOST_STEP) * BOOST_STEP))
    : BOOST_MIN;

/** Supported playback speeds, in cycle order. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** Repeat modes, in cycle order. */
export const REPEAT_MODES = ["off", "queue", "one"] as const;
export type RepeatMode = (typeof REPEAT_MODES)[number];

export interface AudioPrefs {
  /** 0..100 */
  volume: number;
  speed: number;
  repeat: RepeatMode;
}

const DEFAULT_PREFS: AudioPrefs = { volume: 100, speed: 1, repeat: "off" };

/** Stored values are untrusted (hand-edited, older versions, corrupt): validate each field. */
export function loadPrefs(): AudioPrefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(AUDIO_PREFS_KEY) ?? "null");
  } catch {
    // unreadable or blocked storage: fall back to the defaults
  }
  const stored = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const { volume, speed, repeat } = stored;
  return {
    volume:
      typeof volume === "number" && Number.isFinite(volume)
        ? Math.min(100, Math.max(0, Math.round(volume)))
        : DEFAULT_PREFS.volume,
    speed: SPEEDS.find((s) => s === speed) ?? DEFAULT_PREFS.speed,
    repeat: REPEAT_MODES.find((m) => m === repeat) ?? DEFAULT_PREFS.repeat,
  };
}

export function savePrefs(prefs: AudioPrefs): void {
  try {
    localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable: preferences just don't persist
  }
}
