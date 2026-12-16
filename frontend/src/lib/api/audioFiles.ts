import { BASE, req } from "./client";

export const audioFilesApi = {
  /** Moves them to the library's `_originals/`. */
  deleteFiles: (library_id: number, file_ids: number[]) =>
    req<void>(`/audio-files/delete`, {
      method: "POST",
      body: JSON.stringify({ library_id, file_ids }),
    }),

  streamUrl: (id: number) => `${BASE}/audio-files/${id}/stream`,

  filesStreamUrl: (library_id?: number | null) =>
    `${BASE}/audio-files/stream${library_id != null ? `?library_id=${library_id}` : ""}`,
};
