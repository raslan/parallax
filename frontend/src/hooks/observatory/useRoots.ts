import { useMemo } from "react";
import { useLibraryFolders } from "@/hooks/useLibraryFolders";
import type { ObsRoot } from "@/types/observatory";

/**
 * Every library Observatory can browse: the folders added in Settings, with the types each holds
 * and whether a scan of one is running (polled by `useLibraryFolders` while any job runs).
 */
export function useRoots() {
  const { folders, isScanning } = useLibraryFolders();
  const scanning = (folders.data ?? []).map((f) => isScanning(f)).join();
  const data = useMemo<ObsRoot[] | undefined>(
    () =>
      folders.data?.map((f, i) => ({
        id: f.id,
        path: f.path,
        name: f.name,
        mediaStart: f.obs_media_start,
        audioStart: f.obs_audio_start,
        libraries: f.libraries,
        scanActive: scanning.split(",")[i] === "true",
      })),
    [folders.data, scanning],
  );
  return {
    data,
    isPending: folders.isPending,
    error: folders.error,
    refetch: folders.refetch,
  };
}
