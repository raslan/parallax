import { useStreamedByFile } from "@/hooks/useStreamedByFile";
import { organizeSource, type BrowseSource } from "@/lib/browseSource";
import type { FileDetails, OrganizeFile } from "@/types/organize";

/**
 * Streams ffprobe details for a folder's files in the background (see
 * `useStreamedByFile` for batching, caching and failure behaviour). `files` must be
 * referentially stable (query data).
 */
export function useOrganizeDetails(
  folderPath: string,
  files: OrganizeFile[],
  source: BrowseSource = organizeSource,
) {
  const { byPath, loaded, total, done, forget } = useStreamedByFile<FileDetails>({
    resetKey: folderPath,
    files,
    enabled: true,
    fetchBatch: source.getDetails,
  });
  return { details: byPath, loaded, total, done, forget };
}
