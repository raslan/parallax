import type { ObsFavoriteResult, ObsSubtitleTracks, ObsUserData } from "@/types/observatory";
import type { StreamPrepareStatus } from "@/types/stream";
import { playsHev1 } from "@/lib/videoSupport";
import { BASE, rawReq, req } from "./client";

type Param = string | number | boolean | undefined;

/** `a=1&b=x%20y`, in order, leaving out anything undefined (so an unset `library` is not sent). */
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
  /** Your favorites, folder names and covers in one library. */
  data: (libraryId: number) => req<ObsUserData>(route("data", { library: libraryId })),
  /** The dominant colour of a folder's automatic cover (`#rrggbb`), null when unreadable. */
  coverColor: (folder: string, path: string, libraryId: number) =>
    req<{ color: string | null }>(route("cover-color", { library: libraryId, folder, path })),
  clearCache: () => req<{ removed: number }>("/observatory/cache/clear", { method: "POST" }),
  setFavorite: (relPath: string, on: boolean, libraryId: number) =>
    req<ObsFavoriteResult>(
      "/observatory/favorites",
      json({ path: relPath, on, library: libraryId }),
    ),
  /** Which of these absolute paths are starred. */
  matchFavorites: (paths: string[]) =>
    req<{ favorites: string[] }>("/observatory/favorites/match", {
      method: "POST",
      body: JSON.stringify({ paths }),
    }),
  setAlias: (folder: string, name: string | null, libraryId: number) =>
    req<{ folder: string; name: string }>(
      "/observatory/aliases",
      json({ folder, name, library: libraryId }),
    ),
  setCover: (folder: string, relPath: string | null, libraryId: number) =>
    req<{ folder: string; path: string | null; color: string | null }>(
      "/observatory/covers",
      json({ folder, path: relPath, library: libraryId }),
    ),
  subtitleTracks: (relPath: string, rootId: number) =>
    req<ObsSubtitleTracks>(route("subtitle-tracks", { path: relPath, library: rootId })),
  streamPrepare: (relPath: string, rootId: number) =>
    req<StreamPrepareStatus>("/observatory/stream/prepare", {
      method: "POST",
      body: JSON.stringify({ path: relPath, library: rootId, playsHev1: playsHev1() }),
    }),
  /** Poll the prep started by `streamPrepare`. Stable, module-level. */
  streamStatus: (relPath: string, rootId: number) =>
    req<StreamPrepareStatus>(
      route("stream/prepare-status", { path: relPath, library: rootId, playsHev1: playsHev1() }),
    ),
  /**
   * 1024 amplitude buckets (0-255) of an audio file. Throws `PeaksPending` on a 202 (the query
   * retries). A file that cannot be decoded answers flat zeros (`X-Peaks-Failed`), which the
   * waveform draws as its flat placeholder; a 404 throws like any other error.
   */
  peaks: async (relPath: string, rootId: number): Promise<number[]> => {
    const res = await rawReq(route("peaks", { path: relPath, library: rootId }));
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
    await rawReq(route("file", { path: relPath, library: rootId }), {
      headers: { Range: "bytes=0-0" },
    });
  },
};
