import { api, qk } from "@/lib/api";

export interface DiskListing {
  /** The folder itself, with links followed. */
  path: string;
  dirs: string[];
}

/** The query for one folder on the server's disk. */
export const diskListing = (path: string, scannedOnly: boolean) => ({
  queryKey: qk.fsBrowse(path, scannedOnly),
  queryFn: (): Promise<DiskListing> => api.fsBrowse(path, scannedOnly),
  // Only long enough for a folder just read not to be asked for twice.
  staleTime: 1000,
  retry: false,
});

/** `path` as asked for, unless it has `.` or `..` steps only the server can follow. */
export const spelledPath = (path: string, listing: DiskListing) =>
  /(^|\/)\.\.?(\/|$)/.test(path) ? listing.path : path.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
