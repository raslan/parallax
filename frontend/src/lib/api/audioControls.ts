import { BASE, req } from "./client";
import type { TrackChangeBody } from "@/types/audioControls";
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
  applyAudioControls: (files: TrackChangeBody[]) =>
    req<{ job_id: number }>("/audio-controls/apply", {
      method: "POST",
      body: JSON.stringify({ files }),
    }),
  audioControlsThumbnailUrl: (path: string) => `${BASE}/audio-controls/thumbnail?${q(path)}`,
  audioControlsFileUrl: (path: string) => `${BASE}/audio-controls/file?${q(path)}`,
};
