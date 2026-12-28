import { useMemo } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/api/client";
import { diskListing, type DiskListing } from "@/lib/diskListing";
import { sortNames } from "@/lib/folderTree";

const combine = (results: UseQueryResult<DiskListing>[]) => ({
  data: results.map((r) => r.data),
  errors: results.map((r) => (r.data ? null : r.error)),
});

/** What is inside each of these folders on the server's disk, as far as it has loaded. */
export function useDiskListings(paths: string[], scannedOnly: boolean) {
  const { data, errors } = useQueries({
    queries: paths.map((path) => diskListing(path, scannedOnly)),
    combine,
  });
  const key = JSON.stringify(paths);
  return useMemo(() => {
    const folders = new Map<string, string[]>();
    const realPaths = new Map<string, string>();
    const failed = new Map<string, string>();
    (JSON.parse(key) as string[]).forEach((path, i) => {
      const found = data[i];
      if (found) {
        folders.set(path, sortNames(found.dirs));
        realPaths.set(path, found.path);
      } else if (errors[i]) failed.set(path, getErrorMessage(errors[i], "Cannot open folder"));
    });
    return { folders, realPaths, failed };
  }, [key, data, errors]);
}
