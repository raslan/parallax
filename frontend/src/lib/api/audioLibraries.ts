import { req } from "./client";
import type { AudioLibrary } from "@/types/audio";

export const audioLibrariesApi = {
  listLibraries: () => req<AudioLibrary[]>("/audio-libraries"),

  scanLibrary: (id: number, full = false) =>
    req<{ job_id: number }>(`/audio-libraries/${id}/scan${full ? "?full=true" : ""}`, {
      method: "POST",
    }),
};
