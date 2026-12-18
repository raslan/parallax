import { req } from "./client";

export const filesystemApi = {
  fsBrowse: (path: string, scannedOnly = false) =>
    req<{ path: string; parent: string | null; dirs: string[] }>(
      `/fs/browse?path=${encodeURIComponent(path)}${scannedOnly ? "&scanned_only=true" : ""}`,
    ),
};
