/**
 * Test double for the Observatory backend: `mockObservatoryApi()` (call it once at the top of a
 * test file) makes every `observatoryApi` method answer from the in-memory fixtures. There are two
 * libraries (id 1 "Observatory", id 2 "Podcasts") with different trees, and every read and write
 * goes to the library whose id it names (an unknown id is a 404), so a call that forgets or mixes
 * up the id fails a test. Mutations change that state and reads reflect them, as the server would.
 * A test can still
 * `vi.spyOn(observatoryApi, "folder")` over it; the spies are reinstalled before each test, so a
 * `vi.restoreAllMocks()` in `afterEach` is safe.
 */
import { beforeEach, vi } from "vitest";
import { observatoryApi } from "@/lib/api/observatory";
import type {
  ObsAllEntry,
  ObsBreadcrumb,
  ObsEntry,
  ObsFolder,
  ObsFolderOptions,
  ObsFolderView,
  ObsRemovedRoot,
  ObsRoot,
  ObsSearchResult,
  ObsSubtitleTracks,
  ObsSort,
} from "@/types/observatory";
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

const LIBRARY_BASE = {
  lastScanAt: null,
  lastScanStatus: null,
  scanActive: false,
  audioStart: null,
  favorites: 0,
  names: 0,
};
const initialRoots = (): ObsRoot[] => [
  {
    id: 1,
    path: "/media/observatory",
    name: "Observatory",
    position: 0,
    fileCount: 7000,
    ...LIBRARY_BASE,
    favorites: 3,
    names: 2,
  },
  {
    id: 2,
    path: "/media/podcasts",
    name: "Podcasts",
    position: 1,
    fileCount: 4,
    ...LIBRARY_BASE,
    favorites: 38,
    names: 12,
  },
];
const initialRemoved = (): ObsRemovedRoot[] => [
  { id: 3, path: "/media/phone", name: "Old phone dump", favorites: 2, names: 1 },
];
let roots = initialRoots();
let removed = initialRemoved();

/** The library a call names; the server answers 404 for one that is not live. */
function dbOf(rootId: number): ObservatoryFixtures {
  const db = dbs.get(rootId);
  if (!db || !roots.some((r) => r.id === rootId)) throw notFound("library not found");
  return db;
}

/** The one Live Photo in the fixtures: its clip is not an entry, since the Library hides clips. */
/** Subtitles found beside a video, by path. */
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

const parentOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));
const baseName = (relPath: string) => relPath.slice(relPath.lastIndexOf("/") + 1);

function folderOf(db: ObservatoryFixtures, relPath: string): ObsFolder {
  const meta = db.folders.get(relPath);
  if (!meta) throw notFound("folder not found");
  const counts = { video: 0, image: 0, audio: 0, folders: 0 };
  for (const e of db.entries) if (parentOf(e.relPath) === relPath) counts[e.kind]++;
  for (const p of db.folders.keys()) if (p !== "" && parentOf(p) === relPath) counts.folders++;
  const inside = { video: 0, image: 0, audio: 0 };
  for (const e of db.entries) {
    const clip = Object.values(LIVE_PAIRS).includes(e.relPath); // a Live Photo's clip is not counted
    if (!clip && (relPath === "" || e.relPath.startsWith(`${relPath}/`))) inside[e.kind]++;
  }
  const coverPicked = meta.cover !== null;
  const liveClips = new Set(Object.values(LIVE_PAIRS));
  const newest = db.entries
    .filter(
      (e) =>
        (relPath === "" || e.relPath.startsWith(`${relPath}/`)) &&
        (e.kind === "image" || e.kind === "video") &&
        !e.missing &&
        !liveClips.has(e.relPath),
    )
    .sort((a, b) => (b.takenAt ?? b.mtime) - (a.takenAt ?? a.mtime))[0];
  return {
    relPath,
    name: relPath === "" ? "Library" : baseName(relPath),
    ...meta,
    cover: meta.cover ?? newest?.relPath ?? null, // the pick, else the newest file inside
    coverPicked,
    counts,
    inside,
  };
}

function breadcrumbsOf(db: ObservatoryFixtures, relPath: string): ObsBreadcrumb[] {
  const crumbs: ObsBreadcrumb[] = [{ relPath: "", name: folderOf(db, "").name }];
  const parts = relPath === "" ? [] : relPath.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    const f = folderOf(db, p);
    crumbs.push({ relPath: p, name: f.alias ?? f.name });
  }
  return crumbs;
}

const byName = (a: ObsEntry, b: ObsEntry) =>
  a.name.localeCompare(b.name, undefined, { numeric: true });

/** What an entry sorts by, null when it has none (the real route keeps those last). */
function sortValue(e: ObsEntry, sort: ObsSort): number | string | null {
  if (sort === "extension") return e.name.slice(e.name.lastIndexOf(".")).toLowerCase();
  if (sort === "size") return e.size;
  if (sort === "duration") return e.duration;
  if (sort === "bitrate") return e.duration ? (e.size * 8) / e.duration : null;
  if (sort === "added") return e.addedAt ?? e.mtime;
  if (sort === "modified") return e.mtime;
  return e.takenAt ?? e.mtime;
}

function sortEntries(list: ObsEntry[], { sort = "name", dir }: ObsFolderOptions): ObsEntry[] {
  const desc = (dir ?? (sort === "name" || sort === "extension" ? "asc" : "desc")) === "desc";
  const byNameFirst = [...list].sort(byName);
  if (sort === "name") return desc ? byNameFirst.reverse() : byNameFirst;
  const valued = byNameFirst.filter((e) => sortValue(e, sort) !== null);
  const missing = byNameFirst.filter((e) => sortValue(e, sort) === null);
  valued.sort((x, y) => {
    const a = sortValue(x, sort)!;
    const b = sortValue(y, sort)!;
    const order = a < b ? -1 : a > b ? 1 : 0;
    return desc ? -order : order;
  });
  return [...valued, ...missing];
}

const norm = (s: string) => s.normalize("NFC").toLowerCase();
const copy = (e: ObsEntry): ObsEntry => ({ ...e });
const find = (db: ObservatoryFixtures, relPath: string) => {
  const e = db.entries.find((x) => x.relPath === relPath);
  if (!e) throw notFound("file not found");
  return e;
};

const asItem = (r: ObsRoot): ObsRoot => ({ ...r });

export const fixtureObservatoryApi: typeof observatoryApi = {
  roots: async () => roots.map(asItem),
  removedRoots: async () => removed.map((r) => ({ ...r })),
  addRoot: async (path) => {
    const id = Math.max(0, ...roots.map((r) => r.id), ...removed.map((r) => r.id)) + 1;
    const item: ObsRoot = {
      id,
      path,
      name: baseName(path) || path,
      position: roots.length,
      fileCount: 0,
      ...LIBRARY_BASE,
      scanActive: true,
    };
    roots = [...roots, item];
    // The new library lists something, so a page opened on it has a folder to show.
    if (!dbs.has(id)) dbs.set(id, buildSecondLibraryFixtures());
    return { ...item, jobId: 1 };
  },
  removeRoot: async (id, keep) => {
    const gone = roots.find((r) => r.id === id);
    if (!gone) throw notFound("library not found");
    roots = roots.filter((r) => r.id !== id);
    if (keep)
      removed = [
        ...removed,
        {
          id,
          path: gone.path,
          name: gone.name,
          favorites: gone.favorites,
          names: gone.names,
        },
      ];
  },
  removeAllRoots: async (keep) => {
    const count = roots.length;
    if (keep) {
      removed = [
        ...removed,
        ...roots.map((r) => ({
          id: r.id,
          path: r.path,
          name: r.name,
          favorites: r.favorites,
          names: r.names,
        })),
      ];
    }
    roots = [];
    return { removed: count };
  },
  restoreRoot: async (id) => {
    const back = removed.find((r) => r.id === id);
    if (!back) throw notFound("library not found");
    removed = removed.filter((r) => r.id !== id);
    const item: ObsRoot = {
      id,
      path: back.path,
      name: back.name,
      position: roots.length,
      fileCount: 0,
      ...LIBRARY_BASE,
      favorites: back.favorites,
      names: back.names,
    };
    roots = [...roots, item];
    return { ...item, jobId: 1 };
  },
  deleteRootData: async (id) => {
    if (!removed.some((r) => r.id === id)) throw notFound("library not found");
    removed = removed.filter((r) => r.id !== id);
  },
  patchRoot: async (id, body) => {
    const root = roots.find((r) => r.id === id);
    if (!root) throw notFound("library not found");
    root.audioStart = body.audioStart || null;
    return asItem(root);
  },
  clearCache: async () => ({ removed: 0 }),
  scan: async (rootId) => {
    dbOf(rootId);
    return { jobId: 1 };
  },
  refresh: async (rootId) => {
    dbOf(rootId);
    return { jobId: 2 };
  },
  folder: async (path, opts, rootId): Promise<ObsFolderView> => {
    const db = dbOf(rootId);
    const folder = folderOf(db, path);
    const subfolders = [...db.folders.keys()]
      .filter((p) => p !== "" && parentOf(p) === path)
      .map((p) => folderOf(db, p))
      .sort((a, b) => (a.alias ?? a.name).localeCompare(b.alias ?? b.name));
    const direct = db.entries.filter(
      (e) => parentOf(e.relPath) === path && (!opts.kind || e.kind === opts.kind),
    );
    return {
      folder,
      breadcrumbs: breadcrumbsOf(db, path),
      subfolders,
      entries: sortEntries(direct, opts).map(copy),
    };
  },
  allFiles: async (kind, opts, rootId): Promise<ObsAllEntry[]> => {
    const db = dbOf(rootId);
    const files = db.entries.filter((e) => e.kind !== "audio" && (!kind || e.kind === kind));
    return sortEntries(files, { sort: opts.sort, dir: opts.dir }).map((e) => {
      const folder = parentOf(e.relPath);
      const meta = db.folders.get(folder);
      const name = folder === "" ? "Library" : baseName(folder);
      return { ...e, folder, folderName: meta?.alias ?? name };
    });
  },
  search: async (q, rootId): Promise<ObsSearchResult> => {
    const db = dbOf(rootId);
    const needle = norm(q.trim());
    const result: ObsSearchResult = { folders: [], video: [], image: [], audio: [] };
    if (!needle) return result;
    for (const e of [...db.entries].sort(byName)) {
      if (norm(e.name).includes(needle)) result[e.kind].push(copy(e));
    }
    for (const p of db.folders.keys()) {
      if (p === "") continue;
      const f = folderOf(db, p);
      if (norm(f.alias ?? f.name).includes(needle) || norm(f.name).includes(needle))
        result.folders.push(f);
    }
    return result;
  },
  favorites: async (rootId) =>
    dbOf(rootId)
      .entries.filter((e) => e.favorite)
      .map(copy),
  favoriteFolders: async (rootId) => {
    const db = dbOf(rootId);
    const paths = new Set(db.entries.filter((e) => e.favorite).map((e) => parentOf(e.relPath)));
    return [...paths].filter((p) => db.folders.has(p)).map((p) => folderOf(db, p));
  },
  setFavorite: async (relPath, on, rootId) => {
    find(dbOf(rootId), relPath).favorite = on;
    return { relPath, favorite: on };
  },
  setAlias: async (folder, name, rootId) => {
    const db = dbOf(rootId);
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    meta.alias = name?.trim() ? name.trim() : null;
    return folderOf(db, folder);
  },
  setCover: async (folder, relPath, rootId) => {
    const db = dbOf(rootId);
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    if (relPath !== null) find(db, relPath);
    meta.cover = relPath;
    return folderOf(db, folder);
  },
  liveClips: async (paths, rootId) => {
    dbOf(rootId);
    return {
      clips: Object.fromEntries(paths.map((p) => [p, LIVE_PAIRS[p] ?? null])),
    };
  },
  subtitleTracks: async (relPath, rootId) => {
    dbOf(rootId);
    return SUBTITLES[relPath] ?? [];
  },
  streamPrepare: async (_relPath, rootId) => {
    dbOf(rootId);
    return READY_DIRECT;
  },
  streamStatus: async (_relPath, rootId) => {
    dbOf(rootId);
    return READY_DIRECT;
  },
  peaks: async (relPath, rootId) => {
    if (find(dbOf(rootId), relPath).kind !== "audio") throw notFound("not an audio file");
    return fixturePeaks(relPath);
  },
  prepareFile: async () => {},
};

export function mockObservatoryApi(): void {
  beforeEach(() => {
    roots = initialRoots();
    removed = initialRemoved();
    for (const id of [...dbs.keys()]) if (id > 2) dbs.delete(id);
    for (const key of Object.keys(fixtureObservatoryApi) as (keyof typeof observatoryApi)[]) {
      vi.spyOn(observatoryApi, key).mockImplementation(
        fixtureObservatoryApi[key] as (...args: never[]) => never,
      );
    }
  });
}
