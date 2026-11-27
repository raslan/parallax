/**
 * Test double for the Observatory backend: `mockObservatoryApi()` (call it once at the top of a
 * test file) makes every `observatoryApi` method answer from the in-memory fixtures. Mutations
 * change that state and reads reflect them, as the server would. A test can still
 * `vi.spyOn(observatoryApi, "folder")` over it; the spies are reinstalled before each test, so a
 * `vi.restoreAllMocks()` in `afterEach` is safe.
 */
import { beforeEach, vi } from "vitest";
import { observatoryApi } from "@/lib/api/observatory";
import type {
  ObsBreadcrumb,
  ObsEntry,
  ObsFolder,
  ObsFolderOptions,
  ObsFolderView,
  ObsRoot,
  ObsSearchResult,
  ObsSort,
} from "@/types/observatory";
import type { StreamPrepareStatus } from "@/types/stream";
import { buildObservatoryFixtures, fixturePeaks } from "./observatoryFixtures";

const READY_DIRECT: StreamPrepareStatus = {
  status: "ready",
  progress: 100,
  error: null,
  mode: "direct",
  url: null,
};

const db = buildObservatoryFixtures();
let root: string | null = "/media/observatory";

/** The one Live Photo in the fixtures: its clip is not an entry, since the Library hides clips. */
const LIVE_PAIRS: Record<string, string> = {
  "Travel/Iceland/black-sand-beach.jpg": "Travel/Iceland/black-sand-beach.mov",
};

const notFound = (what: string) => new Error(`404: ${JSON.stringify({ detail: what })}`);

const parentOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));
const baseName = (relPath: string) => relPath.slice(relPath.lastIndexOf("/") + 1);

function folderOf(relPath: string): ObsFolder {
  const meta = db.folders.get(relPath);
  if (!meta) throw notFound("folder not found");
  const counts = { video: 0, image: 0, audio: 0, folders: 0 };
  for (const e of db.entries) if (parentOf(e.relPath) === relPath) counts[e.kind]++;
  for (const p of db.folders.keys()) if (p !== "" && parentOf(p) === relPath) counts.folders++;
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
  };
}

function breadcrumbsOf(relPath: string): ObsBreadcrumb[] {
  const crumbs: ObsBreadcrumb[] = [{ relPath: "", name: folderOf("").name }];
  const parts = relPath === "" ? [] : relPath.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    const f = folderOf(p);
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
  if (sort === "added") return e.mtime; // the fixtures carry no first-seen time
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
const find = (relPath: string) => {
  const e = db.entries.find((x) => x.relPath === relPath);
  if (!e) throw notFound("file not found");
  return e;
};

// Every method takes an optional trailing `rootId` that the single fixture root ignores.
export const fixtureObservatoryApi: typeof observatoryApi = {
  root: async () => ({ root, lastScanAt: null, lastScanStatus: null, scanActive: false }),
  roots: async (): Promise<ObsRoot[]> => [
    {
      id: 1,
      path: root ?? "",
      name: "Observatory",
      position: 0,
      lastScanAt: null,
      lastScanStatus: null,
      scanActive: false,
    },
  ],
  setRoot: async (path) => {
    root = path;
    return { root, lastScanAt: null, lastScanStatus: null, scanActive: true, jobId: 1 };
  },
  scan: async () => ({ jobId: 1 }),
  folder: async (path, opts = {}): Promise<ObsFolderView> => {
    const folder = folderOf(path);
    const subfolders = [...db.folders.keys()]
      .filter((p) => p !== "" && parentOf(p) === path)
      .map(folderOf)
      .sort((a, b) => (a.alias ?? a.name).localeCompare(b.alias ?? b.name));
    // As the real route: only name and extension order folders, in the chosen direction.
    if (
      (opts.sort === undefined || opts.sort === "name" || opts.sort === "extension") &&
      opts.dir === "desc"
    ) {
      subfolders.reverse();
    }
    const direct = db.entries.filter(
      (e) => parentOf(e.relPath) === path && (!opts.kind || e.kind === opts.kind),
    );
    return {
      folder,
      breadcrumbs: breadcrumbsOf(path),
      subfolders,
      entries: sortEntries(direct, opts).map(copy),
    };
  },
  search: async (q): Promise<ObsSearchResult> => {
    const needle = norm(q.trim());
    const result: ObsSearchResult = { folders: [], video: [], image: [], audio: [] };
    if (!needle) return result;
    for (const e of [...db.entries].sort(byName)) {
      if (norm(e.name).includes(needle)) result[e.kind].push(copy(e));
    }
    for (const p of db.folders.keys()) {
      if (p === "") continue;
      const f = folderOf(p);
      if (norm(f.alias ?? f.name).includes(needle) || norm(f.name).includes(needle))
        result.folders.push(f);
    }
    return result;
  },
  favorites: async () => db.entries.filter((e) => e.favorite).map(copy),
  favoriteFolders: async () => {
    const paths = new Set(db.entries.filter((e) => e.favorite).map((e) => parentOf(e.relPath)));
    return [...paths].filter((p) => db.folders.has(p)).map(folderOf);
  },
  setFavorite: async (relPath, on) => {
    find(relPath).favorite = on;
    return { relPath, favorite: on };
  },
  setAlias: async (folder, name) => {
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    meta.alias = name?.trim() ? name.trim() : null;
    return folderOf(folder);
  },
  setCover: async (folder, relPath) => {
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    if (relPath !== null) find(relPath);
    meta.cover = relPath;
    return folderOf(folder);
  },
  liveClips: async (paths) => ({
    clips: Object.fromEntries(paths.map((p) => [p, LIVE_PAIRS[p] ?? null])),
  }),
  streamPrepare: async () => READY_DIRECT,
  streamStatus: async () => READY_DIRECT,
  peaks: async (relPath) => {
    if (find(relPath).kind !== "audio") throw notFound("not an audio file");
    return fixturePeaks(relPath);
  },
};

export function mockObservatoryApi(): void {
  beforeEach(() => {
    for (const key of Object.keys(fixtureObservatoryApi) as (keyof typeof observatoryApi)[]) {
      vi.spyOn(observatoryApi, key).mockImplementation(
        fixtureObservatoryApi[key] as (...args: never[]) => never,
      );
    }
  });
}
