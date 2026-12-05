import type {
  ObsAllEntry,
  ObsEntry,
  ObsFavoriteResult,
  ObsFolder,
  ObsFolderOptions,
  ObsFolderView,
  ObsLiveClips,
  ObsSubtitleTracks,
  ObsRemovedRoot,
  ObsRoot,
  ObsRootAdded,
  ObsScanStarted,
  ObsSearchResult,
  ObsSort,
  ObsSortDir,
} from "@/types/observatory";
import type { StreamPrepareStatus } from "@/types/stream";
import { playsHev1 } from "@/lib/videoSupport";
import { BASE, rawReq, req } from "./client";

type Param = string | number | boolean | undefined;

/** `a=1&b=x%20y`, in order, leaving out anything undefined (so an unset `root` is not sent). */
function query(params: Record<string, Param>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
}

/** `/observatory/<route>?<params>` (no `?` when nothing is set), the form `req()` takes. */
function route(name: string, params: Record<string, Param> = {}): string {
  const q = query(params);
  return `/observatory/${name}${q ? `?${q}` : ""}`;
}

/** A browser-facing URL under `/api/observatory` (images, media elements), built in one place. */
export function observatoryUrl(name: string, params: Record<string, Param>): string {
  return `${BASE}${route(name, params)}`;
}

const json = (body: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(body) });

/** The waveform is still being drawn (202). The query layer retries after `retryAfter` seconds. */
export class PeaksPending extends Error {
  constructor(readonly retryAfter: number) {
    super("Waveform is being drawn");
    this.name = "PeaksPending";
  }
}

const PEAK_BUCKETS = 1024;

export const observatoryApi = {
  /** Every Observatory folder, ordered by position. */
  roots: () => req<ObsRoot[]>("/observatory/roots"),
  /** The removed libraries, with the favorites and folder names kept for each. */
  removedRoots: () => req<ObsRemovedRoot[]>(route("roots", { removed: true })),
  /** Add a folder as a library and scan it (refused when it overlaps one already added). */
  addRoot: (path: string) =>
    req<ObsRootAdded>("/observatory/roots", { method: "POST", body: JSON.stringify({ path }) }),
  /** Remove one library; `keep` holds on to its favorites and folder names. */
  removeRoot: (id: number, keep: boolean) =>
    req<void>(route(`roots/${id}`, { keep }), { method: "DELETE" }),
  /** Remove every library the same way. */
  removeAllRoots: (keep: boolean) =>
    req<{ removed: number }>(route("roots", { keep }), { method: "DELETE" }),
  /** Bring a removed library back (its kept favorites and names return) and scan it. */
  restoreRoot: (id: number) =>
    req<ObsRootAdded>(`/observatory/roots/${id}/restore`, { method: "POST" }),
  /** Forget what was kept for a removed library. */
  deleteRootData: (id: number) => req<void>(`/observatory/roots/${id}/data`, { method: "DELETE" }),
  /** Set (or, with null, clear) the folder the Audio page opens in. */
  patchRoot: (id: number, body: { audioStart: string | null }) =>
    req<ObsRoot>(`/observatory/roots/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  /** Delete every library's cached previews and converted audio. */
  clearCache: () => req<{ removed: number }>("/observatory/cache/clear", { method: "POST" }),
  // Every method below takes the library's id (`rootId`), which becomes `?root=` or `root` in the body.
  scan: (rootId: number) =>
    req<ObsScanStarted>(route("scan", { root: rootId }), { method: "POST" }),
  /** Re-read dates and other details for every file in place; favorites and names stay. */
  refresh: (rootId: number) =>
    req<ObsScanStarted>(route("refresh", { root: rootId }), { method: "POST" }),
  folder: (path: string, opts: ObsFolderOptions, rootId: number) =>
    req<ObsFolderView>(
      route("folder", {
        path,
        kind: opts.kind,
        sort: opts.sort,
        dir: opts.dir,
        root: rootId,
      }),
    ),
  /** Every photo and video in one library, sorted like `folder`; audio has its own page. */
  allFiles: (
    kind: "video" | "image" | undefined,
    opts: { sort: ObsSort; dir?: ObsSortDir },
    rootId: number,
  ) => req<ObsAllEntry[]>(route("all", { kind, sort: opts.sort, dir: opts.dir, root: rootId })),
  search: (q: string, rootId: number) => req<ObsSearchResult>(route("search", { q, root: rootId })),
  favorites: (rootId: number) => req<ObsEntry[]>(route("favorites", { root: rootId })),
  /** The folders that hold favorites (one request instead of one per folder). */
  favoriteFolders: (rootId: number) =>
    req<ObsFolder[]>(route("favorites/folders", { root: rootId })),
  setFavorite: (relPath: string, on: boolean, rootId: number) =>
    req<ObsFavoriteResult>("/observatory/favorites", json({ path: relPath, on, root: rootId })),
  setAlias: (folder: string, name: string | null, rootId: number) =>
    req<ObsFolder>("/observatory/aliases", json({ folder, name, root: rootId })),
  setCover: (folder: string, relPath: string | null, rootId: number) =>
    req<ObsFolder>("/observatory/covers", json({ folder, path: relPath, root: rootId })),
  /** The Live Photo clip of each photo path (at most 500), or null; pairs and caches lazily. */
  liveClips: (paths: string[], rootId: number) =>
    req<ObsLiveClips>("/observatory/live-clips", {
      method: "POST",
      body: JSON.stringify({ paths, root: rootId }),
    }),
  /** The subtitles beside a video: `SubtitleTrack`s whose urls serve WebVTT. */
  subtitleTracks: (relPath: string, rootId: number) =>
    req<ObsSubtitleTracks>(route("subtitle-tracks", { path: relPath, root: rootId })),
  /** Start the playback prep for a video. Stable, module-level. */
  streamPrepare: (relPath: string, rootId: number) =>
    req<StreamPrepareStatus>("/observatory/stream/prepare", {
      method: "POST",
      body: JSON.stringify({ path: relPath, root: rootId, playsHev1: playsHev1() }),
    }),
  /** Poll the prep started by `streamPrepare`. Stable, module-level. */
  streamStatus: (relPath: string, rootId: number) =>
    req<StreamPrepareStatus>(
      route("stream/prepare-status", { path: relPath, root: rootId, playsHev1: playsHev1() }),
    ),
  /**
   * 1024 amplitude buckets (0-255) of an audio file. Throws `PeaksPending` on a 202 (the query
   * retries). A file that cannot be decoded answers flat zeros (`X-Peaks-Failed`), which the
   * waveform draws as its flat placeholder; a 404 throws like any other error.
   */
  peaks: async (relPath: string, rootId: number): Promise<number[]> => {
    const res = await rawReq(route("peaks", { path: relPath, root: rootId }));
    if (res.status === 202) {
      const wait = Number(res.headers.get("Retry-After"));
      throw new PeaksPending(wait > 0 ? wait : 2);
    }
    const bytes = Array.from(new Uint8Array(await res.arrayBuffer()));
    if (res.headers.get("X-Peaks-Failed") === "1") return new Array<number>(PEAK_BUCKETS).fill(0);
    return bytes;
  },
  /**
   * Asks for one byte of a file. Whatever copy the server has to make before it can be played
   * is then made, so a queued recording starts at once.
   */
  prepareFile: async (relPath: string, rootId: number): Promise<void> => {
    await rawReq(route("file", { path: relPath, root: rootId }), {
      headers: { Range: "bytes=0-0" },
    });
  },
};
