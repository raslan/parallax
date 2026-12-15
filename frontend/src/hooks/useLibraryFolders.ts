import { useQuery } from "@tanstack/react-query";
import type { KindSummary } from "@/components/settings/FolderCard";
import { api, audioLibrariesApi, imageApi, qk } from "@/lib/api";
import type { CatalogueKind } from "@/types/catalogue";
import type { Job } from "@/types/job";
import type { LibraryFolder } from "@/types/libraryFolder";

const SCAN_KIND: Record<string, CatalogueKind> = {
  scan: "video",
  image_scan: "image",
  audio_scan: "audio",
};

/**
 * The added folders, the removed ones, what each type of a folder holds and which folders are being
 * scanned. Jobs are watched only while one is running.
 */
export function useLibraryFolders() {
  const folders = useQuery({
    queryKey: qk.libraryFolders(),
    queryFn: () => api.getLibraryFolders(),
  });
  const removed = useQuery({
    queryKey: qk.removedLibraryFolders(),
    queryFn: () => api.getRemovedLibraryFolders(),
  });
  const video = useQuery({ queryKey: qk.libraries(), queryFn: () => api.getLibraries() });
  const image = useQuery({
    queryKey: qk.imageLibraries(),
    queryFn: () => imageApi.listLibraries(),
  });
  const audio = useQuery({
    queryKey: qk.audioLibraries(),
    queryFn: () => audioLibrariesApi.listLibraries(),
  });
  const jobs = useQuery<Job[]>({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "pending" || j.status === "running")
        ? 5000
        : false,
  });

  const scanning = new Set(
    (jobs.data ?? [])
      .filter((j) => (j.status === "pending" || j.status === "running") && j.library_id != null)
      .map((j) => `${SCAN_KIND[j.type] ?? ""}:${j.library_id}`),
  );

  const summaries = (folder: LibraryFolder): KindSummary[] =>
    folder.libraries.map(({ kind, id }) => {
      if (kind === "video") {
        const lib = video.data?.find((l) => l.id === id);
        return { kind, count: lib?.file_count ?? 0, scannedAt: lib?.last_scanned_at ?? null };
      }
      if (kind === "image") {
        const lib = image.data?.find((l) => l.id === id);
        return { kind, count: lib?.image_count ?? 0, scannedAt: lib?.last_scanned_at ?? null };
      }
      const lib = audio.data?.find((l) => l.id === id);
      return { kind, count: lib?.file_count ?? 0, scannedAt: lib?.last_scanned_at ?? null };
    });

  const isScanning = (folder: LibraryFolder) =>
    folder.libraries.some((l) => scanning.has(`${l.kind}:${l.id}`));

  return { folders, removed, summaries, isScanning };
}
