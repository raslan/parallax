import { BASE, req } from "./client";
import type { VideoFile } from "@/types/file";

export const filesApi = {
  /** Every video that matches: the list is never paged. */
  getFiles: (params: {
    library_id?: number;
    status?: string;
    sort_by?: string;
    sort_dir?: string;
  }) => {
    const q = new URLSearchParams();
    if (params.library_id !== undefined) q.set("library_id", String(params.library_id));
    if (params.status) q.set("status", params.status);
    if (params.sort_by) q.set("sort_by", params.sort_by);
    if (params.sort_dir) q.set("sort_dir", params.sort_dir);
    return req<VideoFile[]>(`/files?${q}`);
  },
  thumbnailUrl: (id: number, version?: string | number | null) =>
    `${BASE}/files/${id}/thumbnail${version ? `?v=${encodeURIComponent(String(version))}` : ""}`,
  streamUrl: (id: number) => `${BASE}/files/${id}/stream`,
  subtitleTracksUrl: (id: number) => `${BASE}/files/${id}/subtitle-tracks`,
  /** `folder` is relative to the library root; leave it out for the whole library. */
  triggerPhashScan: (library_id: number, opts: { folder?: string; recurse?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (opts.folder !== undefined) q.set("folder", opts.folder);
    if (opts.recurse !== undefined) q.set("recurse", String(opts.recurse));
    return req<{ job_id: number; message: string }>(`/libraries/${library_id}/phash-scan?${q}`, {
      method: "POST",
    });
  },
  filesStreamUrl: (library_id?: number | null) =>
    `${BASE}/files/stream${library_id != null ? `?library_id=${library_id}` : ""}`,
};
