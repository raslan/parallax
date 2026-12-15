import { req } from "./client";
import type { CatalogueKind } from "@/types/catalogue";
import type { LibraryFolder, MediaCounts } from "@/types/libraryFolder";

export const libraryFoldersApi = {
  /** Every added folder with the video, image and audio libraries it holds. */
  getLibraryFolders: () => req<LibraryFolder[]>("/library-folders"),
  /** What a folder holds, before it is added. */
  previewLibraryFolder: (path: string) =>
    req<MediaCounts>(`/library-folders/preview?path=${encodeURIComponent(path)}`),
  /** Adds the folder as one library per kind; a 409 names the library that already covers it. */
  createLibraryFolder: (body: { path: string; kinds: CatalogueKind[] }) =>
    req<LibraryFolder>("/library-folders", { method: "POST", body: JSON.stringify(body) }),
};
