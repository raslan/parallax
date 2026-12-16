import { useMemo } from "react";
import { useLibraryFolders } from "@/hooks/useLibraryFolders";
import type { ObsRoot } from "@/types/observatory";

const segments = (path: string) => path.split("/").filter(Boolean).join("/");

/** A stored start folder (a full path) as a path inside its library; null for the top or outside it. */
function startInside(folderPath: string, start: string | null): string | null {
  if (!start) return null;
  const root = segments(folderPath);
  const prefix = root ? `${root}/` : "";
  const full = segments(start);
  return full.startsWith(prefix) && full !== root ? full.slice(prefix.length) : null;
}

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
        mediaStart: startInside(f.path, f.obs_media_start),
        audioStart: startInside(f.path, f.obs_audio_start),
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
