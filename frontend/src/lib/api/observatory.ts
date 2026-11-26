import type {
  ObsBreadcrumb,
  ObsEntry,
  ObsFolder,
  ObsFolderOptions,
  ObsFolderView,
  ObsScanState,
  ObsSearchResult,
} from "@/types/observatory";
import type { StreamPrepareStatus } from "@/types/stream";
import { BASE } from "./client";
import { buildObservatoryFixtures, fixturePeaks } from "./observatoryFixtures";

const READY_DIRECT: StreamPrepareStatus = {
  status: "ready",
  progress: 100,
  error: null,
  mode: "direct",
  url: null,
};

// Phase 0: every method answers from in-memory fixtures. The signatures are the contract;
// the bodies become `req()` calls when the backend lands.
const db = buildObservatoryFixtures();
let root: string | null = "/media/observatory";

const notFound = (what: string) => new Error(`404: ${JSON.stringify({ detail: what })}`);

const parentOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));
const baseName = (relPath: string) => relPath.slice(relPath.lastIndexOf("/") + 1);

function folderOf(relPath: string): ObsFolder {
  const meta = db.folders.get(relPath);
  if (!meta) throw notFound("folder not found");
  const counts = { video: 0, image: 0, audio: 0, folders: 0 };
  for (const e of db.entries) if (parentOf(e.relPath) === relPath) counts[e.kind]++;
  for (const p of db.folders.keys()) if (p !== "" && parentOf(p) === relPath) counts.folders++;
  return { relPath, name: relPath === "" ? "Library" : baseName(relPath), ...meta, counts };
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

function sortEntries(list: ObsEntry[], sort: ObsFolderOptions["sort"]): ObsEntry[] {
  const out = [...list];
  if (sort === "size") out.sort((a, b) => b.size - a.size || byName(a, b));
  else if (sort === "date")
    out.sort((a, b) => (b.takenAt ?? b.mtime) - (a.takenAt ?? a.mtime) || byName(a, b));
  else out.sort(byName);
  return out;
}

const norm = (s: string) => s.normalize("NFC").toLowerCase();
const copy = (e: ObsEntry): ObsEntry => ({ ...e });
const find = (relPath: string) => {
  const e = db.entries.find((x) => x.relPath === relPath);
  if (!e) throw notFound("file not found");
  return e;
};

export const observatoryApi = {
  root: async (): Promise<{ root: string | null }> => ({ root }),
  setRoot: async (path: string): Promise<{ root: string | null }> => {
    root = path;
    return { root };
  },
  scan: async (): Promise<ObsScanState> => ({ status: "done", scanned: db.entries.length }),
  folder: async (path: string, opts: ObsFolderOptions = {}): Promise<ObsFolderView> => {
    const folder = folderOf(path);
    const subfolders = [...db.folders.keys()]
      .filter((p) => p !== "" && parentOf(p) === path)
      .map(folderOf)
      .sort((a, b) => (a.alias ?? a.name).localeCompare(b.alias ?? b.name));
    const direct = db.entries.filter(
      (e) => parentOf(e.relPath) === path && (!opts.kind || e.kind === opts.kind),
    );
    return {
      folder,
      breadcrumbs: breadcrumbsOf(path),
      subfolders,
      entries: sortEntries(direct, opts.sort).map(copy),
    };
  },
  search: async (q: string): Promise<ObsSearchResult> => {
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
  favorites: async (): Promise<ObsEntry[]> => db.entries.filter((e) => e.favorite).map(copy),
  setFavorite: async (relPath: string, on: boolean): Promise<void> => {
    find(relPath).favorite = on;
  },
  setAlias: async (folder: string, name: string | null): Promise<void> => {
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    meta.alias = name?.trim() ? name.trim() : null;
  },
  setCover: async (folder: string, relPath: string | null): Promise<void> => {
    const meta = db.folders.get(folder);
    if (!meta) throw notFound("folder not found");
    if (relPath !== null) find(relPath);
    meta.cover = relPath;
  },
  /** The original file's URL (`/api/observatory/file` once the backend lands). */
  fileUrl: (relPath: string): string =>
    `${BASE}/observatory/file?path=${encodeURIComponent(relPath)}`,
  /** Start the playback prep for a video (direct play in the fixtures). Stable, module-level. */
  streamPrepare: async (relPath: string): Promise<StreamPrepareStatus> => {
    void relPath;
    return READY_DIRECT;
  },
  /** Poll the prep started by `streamPrepare`. Stable, module-level. */
  streamStatus: async (relPath: string): Promise<StreamPrepareStatus> => {
    void relPath;
    return READY_DIRECT;
  },
  /** 1024 amplitude buckets (0-255) of an audio entry. */
  peaks: async (relPath: string): Promise<number[]> => {
    if (find(relPath).kind !== "audio") throw notFound("not an audio file");
    return fixturePeaks(relPath);
  },
};
