import { BASE } from "./client";

export const filesApi = {
  thumbnailUrl: (id: number, version?: string | number | null) =>
    `${BASE}/files/${id}/thumbnail${version ? `?v=${encodeURIComponent(String(version))}` : ""}`,
  streamUrl: (id: number) => `${BASE}/files/${id}/stream`,
  subtitleTracksUrl: (id: number) => `${BASE}/files/${id}/subtitle-tracks`,
  filesStreamUrl: (library_id?: number | null) =>
    `${BASE}/files/stream${library_id != null ? `?library_id=${library_id}` : ""}`,
};
