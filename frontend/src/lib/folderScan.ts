import { api, audioLibrariesApi, imageApi } from "@/lib/api";
import type { CatalogueKind } from "@/types/catalogue";

type FolderLibrary = { kind: CatalogueKind; id: number };

/**
 * A listing scan only: it makes the files appear. Hashes and detections wait until they are asked
 * for. `full` reads every video and audio file again instead of keeping what is unchanged.
 */
function startScan({ kind, id }: FolderLibrary, full: boolean) {
  if (kind === "video") return api.scanLibrary(id, full);
  if (kind === "audio") return audioLibrariesApi.scanLibrary(id, full);
  return imageApi.scanLibrary(id, { run_phash: false, run_nudenet: false, reset: false });
}

/** Starts the listing scan of each type of a folder; one that is already running (409) is fine. */
export function scanFolderLibraries(libraries: FolderLibrary[], full = false) {
  return Promise.allSettled(libraries.map((lib) => startScan(lib, full)));
}
