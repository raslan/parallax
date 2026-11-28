/**
 * Phase 0 stand-in for the Observatory backend: a deterministic library tree (no
 * randomness) that `mockObservatoryApi` serves in tests. No production code imports this.
 */
import type { ObsEntry, ObsKind } from "@/types/observatory";

type FixtureFolderMeta = {
  alias: string | null;
  cover: string | null;
  color: string | null;
};

export type ObservatoryFixtures = {
  entries: ObsEntry[];
  /** Every folder's relPath ("" is the root) with its editable metadata. */
  folders: Map<string, FixtureFolderMeta>;
};

const MB = 1024 * 1024;
/** 2024-01-01T00:00:00Z */
const BASE = 1_704_067_200;
const DAY = 86_400;
const PEAK_BUCKETS = 1024;

type Extra = Partial<Omit<ObsEntry, "relPath" | "name" | "kind">>;

function entry(relPath: string, kind: ObsKind, extra: Extra = {}): ObsEntry {
  return {
    relPath,
    name: relPath.slice(relPath.lastIndexOf("/") + 1),
    kind,
    size: 4 * MB,
    mtime: BASE,
    width: kind === "audio" ? null : 4000,
    height: kind === "audio" ? null : 3000,
    duration: kind === "image" ? null : 60,
    orientation: kind === "image" ? 1 : null,
    takenAt: null,
    missing: false,
    favorite: false,
    ...extra,
  };
}

const image = (rel: string, w: number, h: number, extra: Extra = {}) =>
  entry(rel, "image", { width: w, height: h, size: Math.round((w * h) / 4), ...extra });

const video = (rel: string, w: number, h: number, duration: number, extra: Extra = {}) =>
  entry(rel, "video", {
    width: w,
    height: h,
    duration,
    size: Math.round(duration * 1.5 * MB),
    ...extra,
  });

const audio = (rel: string, duration: number, extra: Extra = {}) =>
  entry(rel, "audio", { duration, size: Math.round(duration * 0.12 * MB), ...extra });

function handCrafted(): ObsEntry[] {
  return [
    image("Travel/Iceland/black-sand-beach.jpg", 6000, 4000, { takenAt: BASE + 40 * DAY }),
    image("Travel/Iceland/rain over glacier.jpg", 4000, 3000, { takenAt: BASE + 41 * DAY }),
    image("Travel/Iceland/northern lights.jpg", 5472, 3648, {
      takenAt: BASE + 42 * DAY,
      favorite: true,
    }),
    video("Travel/Iceland/waterfall drone.mp4", 3840, 2160, 94, { takenAt: BASE + 43 * DAY }),
    video("Travel/Japan 2023/Kyoto rain.mp4", 1920, 1080, 128, { takenAt: BASE - 90 * DAY }),
    video("Travel/Japan 2023/渋谷スクランブル交差点.mov", 1080, 1920, 42, {
      takenAt: BASE - 88 * DAY,
    }),
    image("Travel/Japan 2023/torii gate.jpg", 3000, 4000, {
      takenAt: BASE - 91 * DAY,
      orientation: 1,
    }),
    image("Travel/Japan 2023/ramen.jpg", 4032, 3024, {
      takenAt: BASE - 89 * DAY,
      orientation: 6,
      favorite: true,
    }),
    image("Travel/Japan 2023/Tokyo Tower.jpg", 3024, 4032, {
      takenAt: BASE - 87 * DAY,
      orientation: 8,
    }),
    video("Family/Birthday party.mp4", 1920, 1080, 312, {
      takenAt: BASE - 200 * DAY,
      favorite: true,
    }),
    video("Family/missing-birthday-toast.mp4", 1920, 1080, 18, {
      takenAt: BASE - 200 * DAY,
      missing: true,
      favorite: true,
    }),
    image("Family/Grandma's garden.jpg", 3000, 3000, { takenAt: BASE - 120 * DAY }),
    image("Odd names/panorama-ridge.jpg", 12000, 1500),
    image("Odd names/tall-screenshot.png", 800, 6000),
    image("Odd names/🌅 sunrise ☕ coffee.jpg", 3000, 4000, { orientation: 6 }),
    image("Odd names/café déjà vu naïve — résumé.jpg", 2000, 2000),
    image("Odd names/日本語のファイル名.png", 1600, 900),
    image(
      `Odd names/${"a very long file name that keeps going ".repeat(4).trim()}.jpg`,
      3000,
      2000,
    ),
    video("Odd names/ultrawide-cinema.mkv", 5120, 1440, 75),
    video("Odd names/vertical-story.mp4", 1080, 1920, 15, { orientation: 8 }),
    image("Odd names/rotated-by-exif.jpg", 3000, 4000, { orientation: 8 }),
    audio("Audio/Field recordings/rain on tin roof.flac", 600, { favorite: true }),
    audio("Audio/Field recordings/forest at dawn.wav", 1800),
    audio("Audio/Field recordings/Café ambience — Lisboa.mp3", 900),
    audio("Audio/Podcasts/Episode 12 - The long way round.mp3", 3300),
    audio("Audio/Podcasts/Episode 13 - rainy day special.mp3", 2700),
    audio("Audio/Sleep/ocean waves 🌊.ogg", 7200),
  ];
}

/** 7,000 files in one folder: mostly photos, some clips, with varied shapes and a few rotated. */
function phoneDump(): ObsEntry[] {
  const shapes: [number, number][] = [
    [4032, 3024],
    [3024, 4032],
    [4000, 3000],
    [3000, 3000],
    [1920, 1080],
    [1080, 1920],
    [6000, 2000],
  ];
  const out: ObsEntry[] = [];
  for (let i = 0; i < 7000; i++) {
    const n = String(i + 1).padStart(4, "0");
    const [w, h] = shapes[i % shapes.length]!;
    const takenAt = BASE - (7000 - i) * 1800;
    if (i % 13 === 0) {
      out.push(
        video(`Archive/Phone dump/VID_${n}.mp4`, w, h, 5 + (i % 90), { takenAt, mtime: takenAt }),
      );
    } else {
      out.push(
        image(`Archive/Phone dump/IMG_${n}.jpg`, w, h, {
          takenAt,
          mtime: takenAt,
          orientation: i % 7 === 1 ? 6 : 1,
          favorite: i % 500 === 0,
        }),
      );
    }
  }
  return out;
}

/** Deterministic pseudo-waveform: 1024 buckets of 0-255. */
export function fixturePeaks(relPath: string): number[] {
  let seed = 0;
  for (let i = 0; i < relPath.length; i++) seed = (seed * 31 + relPath.charCodeAt(i)) >>> 0;
  const f1 = 3 + (seed % 7);
  const f2 = 17 + (seed % 23);
  return Array.from({ length: PEAK_BUCKETS }, (_, i) => {
    const t = i / PEAK_BUCKETS;
    const envelope = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * t * f1));
    const detail = 0.5 + 0.5 * Math.sin(2 * Math.PI * t * f2 + seed);
    return Math.round(255 * Math.min(1, envelope * (0.4 + 0.6 * detail)));
  });
}

export function buildObservatoryFixtures(): ObservatoryFixtures {
  const entries = [...handCrafted(), ...phoneDump()];
  const folders = new Map<string, FixtureFolderMeta>([
    ["", { alias: null, cover: null, color: null }],
  ]);
  const addFolder = (path: string) => {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join("/");
      if (!folders.has(p)) folders.set(p, { alias: null, cover: null, color: null });
    }
  };
  for (const e of entries) addFolder(e.relPath.slice(0, Math.max(0, e.relPath.lastIndexOf("/"))));
  addFolder("Travel/Empty trip");
  folders.get("Family")!.color = "#d9486a"; // the rest stay null: the accent fallback
  folders.get("Travel")!.color = "#3a7bd5";
  folders.get("Audio")!.alias = "Sounds";
  return { entries, folders };
}

/**
 * A second, much smaller library ("Podcasts", id 2). Its tree is different, so a request that
 * forgets its library id answers with the wrong files and a test notices. One path is in both
 * libraries on purpose: a flag or a "now playing" mark must not cross over on a shared path.
 */
export function buildSecondLibraryFixtures(): ObservatoryFixtures {
  const entries = [
    audio("Episodes/Pilot.mp3", 1500, { favorite: true }),
    audio("Episodes/Finale.mp3", 2400),
    image("Recipes/pasta.jpg", 4000, 3000, { takenAt: BASE + 10 * DAY }),
    video("Recipes/dough.mp4", 1920, 1080, 95, { takenAt: BASE + 11 * DAY }),
    image("Travel/Japan 2023/torii gate.jpg", 3000, 4000, { takenAt: BASE + 12 * DAY }),
  ];
  const folders = new Map<string, FixtureFolderMeta>([
    ["", { alias: null, cover: null, color: null }],
    ["Episodes", { alias: null, cover: null, color: null }],
    ["Recipes", { alias: "Kitchen", cover: null, color: null }],
    ["Travel", { alias: null, cover: null, color: null }],
    ["Travel/Japan 2023", { alias: null, cover: null, color: null }],
  ]);
  return { entries, folders };
}
