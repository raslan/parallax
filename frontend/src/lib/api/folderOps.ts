import { req } from "./client";
import type { MergePreview } from "@/types/libraryFolder";

/** Folder changes inside a library folder. Every path is relative to it. */
export const folderOpsApi = {
  rename: (folderId: number, path: string, name: string) =>
    req<{ path: string }>(`/library-folders/${folderId}/rename-folder`, {
      method: "POST",
      body: JSON.stringify({ path, name }),
    }),
  listFolders: (folderId: number) =>
    req<{ folders: string[] }>(`/library-folders/${folderId}/folders`),
  /** What a merge would do; nothing changes. */
  mergePreview: (folderId: number, source: string, dest: string) =>
    req<MergePreview>(
      `/library-folders/${folderId}/merge-preview?${new URLSearchParams({ source, dest })}`,
    ),
  /** `job_id` is null when the files moved at once. */
  merge: (folderId: number, source: string, dest: string) =>
    req<{ job_id: number | null }>(`/library-folders/${folderId}/merge-folder`, {
      method: "POST",
      body: JSON.stringify({ source, dest }),
    }),
};
