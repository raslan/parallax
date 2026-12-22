import { BASE, rawReq, req } from "./client";
import type { Detection, TrackChangeBody } from "@/types/audioControls";
import type { FileDetails, OrganizeFile, OrganizeFolder, ScanState } from "@/types/organize";
import type { StreamPrepareStatus } from "@/types/stream";
import { playsHev1 } from "@/lib/videoSupport";

const q = (path: string) => `path=${encodeURIComponent(path)}`;

export const audioControlsApi = {
  getAudioControlsRoot: () => req<{ root: string | null }>("/audio-controls/root"),
  putAudioControlsRoot: (path: string) =>
    req<{ root: string | null }>("/audio-controls/root", {
      method: "PUT",
      body: JSON.stringify({ path }),
    }),
  startAudioControlsScan: (force = false) =>
    req<ScanState>(`/audio-controls/scan${force ? "?force=true" : ""}`, { method: "POST" }),
  getAudioControlsScan: () => req<ScanState>("/audio-controls/scan"),
  getAudioControlsFolder: (path: string) =>
    req<OrganizeFolder>(`/audio-controls/folder?${q(path)}`),
  getAudioControlsFiles: (path: string) => req<OrganizeFile[]>(`/audio-controls/files?${q(path)}`),
  getAudioControlsDetails: (paths: string[]) =>
    req<{ details: Record<string, FileDetails | null> }>("/audio-controls/details", {
      method: "POST",
      body: JSON.stringify({ paths }),
    }),
  audioControlsStreamPrepare: (path: string) =>
    req<StreamPrepareStatus>("/audio-controls/stream/prepare", {
      method: "POST",
      body: JSON.stringify({ path, plays_hev1: playsHev1() }),
    }),
  audioControlsStreamPrepareStatus: (path: string) =>
    req<StreamPrepareStatus>(
      `/audio-controls/stream/prepare-status?${q(path)}&plays_hev1=${playsHev1()}`,
    ),
  /** A short MP3 of audio track `track` (numbered from 0 in file order). */
  getAudioControlsSample: async (path: string, track: number, signal?: AbortSignal) => {
    const res = await rawReq(`/audio-controls/sample?${q(path)}&track=${track}`, { signal });
    return { audio: await res.blob(), silent: res.headers.get("X-Sample-Silent") === "1" };
  },
  /** At most ten tracks a request. */
  detectAudioLanguages: (items: { path: string; track: number }[], signal?: AbortSignal) =>
    req<{ results: Detection[] }>("/audio-controls/detect", {
      method: "POST",
      body: JSON.stringify({ items }),
      signal,
    }),
  applyAudioControls: (files: TrackChangeBody[]) =>
    req<{ job_id: number }>("/audio-controls/apply", {
      method: "POST",
      body: JSON.stringify({ files }),
    }),
  audioControlsThumbnailUrl: (path: string) => `${BASE}/audio-controls/thumbnail?${q(path)}`,
  audioControlsFileUrl: (path: string) => `${BASE}/audio-controls/file?${q(path)}`,
};
