import { movePerLibrary, useMoveToOriginals } from "@/hooks/useMoveToOriginals";
import { audioFilesApi, qk } from "@/lib/api";
import type { AudioFile } from "@/types/audio";

export function useDeleteAudioFiles(items: AudioFile[]) {
  return useMoveToOriginals(items, {
    kind: "audio",
    noun: "file",
    move: (picked, drop) => movePerLibrary(items, picked, audioFilesApi.deleteFiles, drop),
    refresh: [qk.audioLibraries()],
  });
}
