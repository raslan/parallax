import { req } from "./client";
import { scopeQuery, type ScopeOptions } from "./scopeQuery";
import type { ImageLibrary, ImageScanRequest, LiveClip } from "@/types/image";

function jobQuery(library_id?: number, scope?: ScopeOptions): string {
  const q = new URLSearchParams(scopeQuery(scope));
  if (library_id != null) q.set("library_id", String(library_id));
  const text = q.toString();
  return text ? `?${text}` : "";
}

export const imageApi = {
  listLibraries: () => req<ImageLibrary[]>("/image-libraries"),

  createLibrary: (body: { name?: string; path: string }) =>
    req<ImageLibrary>("/image-libraries", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteLibrary: (id: number, delete_leftovers = false) =>
    req<void>(`/image-libraries/${id}?delete_leftovers=${delete_leftovers}`, { method: "DELETE" }),
  libraryLeftovers: (id: number) =>
    req<{ has_leftovers: boolean; dir_name: string; count: number; total_bytes: number }>(
      `/image-libraries/${id}/leftovers`,
    ),

  scanLibrary: (id: number, opts: ImageScanRequest) =>
    req<{ job_id: number }>(`/image-libraries/${id}/scan`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),

  // On-demand extraction — mirrors video's find-duplicates: kicks a job, caller
  // polls it, then refetches the read endpoint.
  // `scope` needs a library_id: a folder is relative to one library's root.
  extractPhash: (library_id?: number, scope?: ScopeOptions) =>
    req<{ job_id: number; missing: number }>(
      `/images/extract-phash${jobQuery(library_id, scope)}`,
      { method: "POST" },
    ),
  scanContent: (library_id?: number, scope?: ScopeOptions) =>
    req<{ job_id: number; missing: number }>(`/images/scan-content${jobQuery(library_id, scope)}`, {
      method: "POST",
    }),

  thumbnailUrl: (id: number, version?: string | number | null) =>
    `/api/images/${id}/thumbnail${version ? `?v=${encodeURIComponent(String(version))}` : ""}`,
  fullUrl: (id: number) => `/api/images/${id}/full`,
  liveClipUrl: (id: number) => `/api/images/${id}/live`,
  streamUrl: (library_id?: number | null) =>
    `/api/images/stream${library_id != null ? `?library_id=${library_id}` : ""}`,

  /** Moves the files to Originals. */
  deleteFiles: (ids: number[]) =>
    req<{ moved: number }>("/images/remove", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),

  liveClips: (ids: number[]) =>
    req<{ clips: Record<number, LiveClip> }>("/images/live-clips", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
};
