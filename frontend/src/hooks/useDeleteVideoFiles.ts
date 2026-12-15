import { movePerLibrary, useMoveToOriginals } from "@/hooks/useMoveToOriginals";
import { api, qk } from "@/lib/api";
import type { VideoFile } from "@/types/file";

export function useDeleteVideoFiles(items: VideoFile[]) {
  return useMoveToOriginals(items, {
    kind: "video",
    noun: "file",
    move: (picked, drop) => movePerLibrary(items, picked, api.deleteCleanupFiles, drop),
    refresh: [qk.libraries()],
  });
}
