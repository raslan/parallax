import { beforeEach, vi } from "vitest";
import { api, audioLibrariesApi, imageApi } from "@/lib/api";
import { observatoryApi } from "@/lib/api/observatory";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";
import type { LibraryFolder } from "@/types/libraryFolder";
import type { ObsEntry, ObsSubtitleTracks, ObsUserData } from "@/types/observatory";
import type { StreamPrepareStatus } from "@/types/stream";
import {
  buildObservatoryFixtures,
  buildSecondLibraryFixtures,
  fixturePeaks,
  type ObservatoryFixtures,
} from "./observatoryFixtures";

const READY_DIRECT: StreamPrepareStatus = {
  status: "ready",
  progress: 100,
  error: null,
  mode: "direct",
  url: null,
};

const dbs = new Map<number, ObservatoryFixtures>([
  [1, buildObservatoryFixtures()],
  [2, buildSecondLibraryFixtures()],
]);

const FOLDERS = (): LibraryFolder[] => [
  {
    id: 1,
    name: "Observatory",
    path: "/media/observatory",
    libraries: [
      { kind: "video", id: 11 },
      { kind: "image", id: 12 },
      { kind: "audio", id: 13 },
    ],
    removed_kinds: [],
    obs_media_start: null,
    obs_audio_start: null,
  },
  {
    id: 2,
    name: "Podcasts",
    path: "/media/podcasts",
    libraries: [
      { kind: "video", id: 21 },
      { kind: "image", id: 22 },
      { kind: "audio", id: 23 },
    ],
    removed_kinds: [],
    obs_media_start: null,
    obs_audio_start: null,
  },
];
let folders = FOLDERS();

const SUBTITLES: Record<string, ObsSubtitleTracks> = {
  "Travel/clip.mp4": [
    {
      lang: "en",
      label: "English",
      hearingImpaired: false,
      machineMade: false,
      url: "/api/observatory/subtitle?path=x&root=1&sub=tokyo%20walk.en.srt",
    },
  ],
};

const LIVE_PAIRS: Record<string, string> = {
  "Travel/Iceland/black-sand-beach.jpg": "Travel/Iceland/black-sand-beach.mov",
};

const notFound = (what: string) => new Error(`404: ${JSON.stringify({ detail: what })}`);

function dbOf(folderId: number): ObservatoryFixtures {
  const db = dbs.get(folderId);
  if (!db || !folders.some((f) => f.id === folderId)) throw notFound("library not found");
  return db;
}

const find = (db: ObservatoryFixtures, relPath: string) => {
  const e = db.entries.find((x) => x.relPath === relPath);
  if (!e) throw notFound("file not found");
  return e;
};

/** The catalogue row the shared endpoint would answer for a fixture entry. */
function rowOf(folderId: number, e: ObsEntry, id: number): CatalogueRow {
  return {
    id,
    kind: e.kind,
    library_id: folderId * 10 + (e.kind === "video" ? 1 : e.kind === "image" ? 2 : 3),
    rel_path: e.relPath,
    name: e.name,
    size: e.size,
    mtime: e.mtime,
    ...(e.addedAt != null ? { added_at: new Date(e.addedAt * 1000).toISOString() } : {}),
    ...(e.takenAt != null ? { taken_at: e.takenAt } : {}),
    ...(e.width != null ? { width: e.width } : {}),
    ...(e.height != null ? { height: e.height } : {}),
    ...(e.duration != null ? { duration: e.duration } : {}),
    ...(e.orientation != null ? { orientation: e.orientation } : {}),
    ...(LIVE_PAIRS[e.relPath] ? { live_clip: LIVE_PAIRS[e.relPath] } : {}),
    has_thumbnail: true,
    has: [],
    missing: [],
  };
}

/** What the screens read for one library: its stored choices as the data route answers them. */
function userDataOf(db: ObservatoryFixtures): ObsUserData {
  return {
    favorites: db.entries
      .filter((e) => e.favorite)
      .map((e) => ({ path: e.relPath, createdAt: "2024-01-01T00:00:00Z" })),
    aliases: [...db.folders]
      .filter(([, m]) => m.alias)
      .map(([folder, m]) => ({ folder, name: m.alias as string })),
    covers: [...db.folders]
      .filter(([, m]) => m.cover)
      .map(([folder, m]) => ({ folder, path: m.cover, color: m.color })),
  };
}

export const fixtureObservatoryApi: typeof observatoryApi = {
  data: async (folderId) => userDataOf(dbOf(folderId)),
  matchFavorites: async () => ({ favorites: [] }),
  coverColor: async (folder, _path, folderId) => ({
    color: dbOf(folderId).folders.get(folder)?.color ?? null,
  }),
  clearCache: async () => ({ removed: 0 }),
  setFavorite: async (relPath, on, folderId) => {
    find(dbOf(folderId), relPath).favorite = on;
    return { relPath, favorite: on };
  },
  setAlias: async (folder, name, folderId) => {
    const meta = dbOf(folderId).folders.get(folder);
    if (!meta) throw notFound("folder not found");
    meta.alias = name?.trim() ? name.trim() : null;
    return { folder, name: meta.alias ?? "" };
  },
  setCover: async (folder, relPath, folderId) => {
    const db = dbOf(folderId);
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    if (relPath !== null) find(db, relPath);
    meta.cover = relPath;
    return { folder, path: relPath, color: meta.color };
  },
  subtitleTracks: async (relPath, folderId) => {
    dbOf(folderId);
    return SUBTITLES[relPath] ?? [];
  },
  streamPrepare: async (_relPath, folderId) => {
    dbOf(folderId);
    return READY_DIRECT;
  },
  streamStatus: async (_relPath, folderId) => {
    dbOf(folderId);
    return READY_DIRECT;
  },
  peaks: async (relPath, folderId) => {
    if (find(dbOf(folderId), relPath).kind !== "audio") throw notFound("not an audio file");
    return fixturePeaks(relPath);
  },
  prepareFile: async () => {},
};

/** Rows of one kind of a fixture library, as `GET /catalogue` answers them. */
function fixtureRows(folderId: number, kind: CatalogueKind): CatalogueRow[] {
  return dbOf(folderId)
    .entries.filter((e) => e.kind === kind && !e.missing)
    .map((e, i) => rowOf(folderId, e, i + 1));
}

/** Library folders the mock lists: change them in a test to add, remove or scan one. */
export function fixtureFolders(): LibraryFolder[] {
  return folders;
}

export function mockObservatoryApi(): void {
  beforeEach(() => {
    folders = FOLDERS();
    for (const id of [...dbs.keys()]) if (id > 2) dbs.delete(id);
    vi.spyOn(api, "getLibraryFolders").mockImplementation(async () => folders);
    vi.spyOn(api, "getRemovedLibraryFolders").mockResolvedValue([]);
    vi.spyOn(api, "getLibraries").mockResolvedValue([]);
    vi.spyOn(imageApi, "listLibraries").mockResolvedValue([]);
    vi.spyOn(audioLibrariesApi, "listLibraries").mockResolvedValue([]);
    vi.spyOn(api, "getJobs").mockResolvedValue([]);
    vi.spyOn(api, "getCatalogue").mockImplementation(async (folderId, kind) =>
      fixtureRows(folderId, kind),
    );
    for (const key of Object.keys(fixtureObservatoryApi) as (keyof typeof observatoryApi)[]) {
      vi.spyOn(observatoryApi, key).mockImplementation(
        fixtureObservatoryApi[key] as (...args: never[]) => never,
      );
    }
  });
}
