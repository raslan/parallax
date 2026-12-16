import { req } from "./client";
import { scopeQuery, type ScopeOptions } from "./scopeQuery";
import type { CatalogueKind, Measurement } from "@/types/catalogue";
import type { KindLeftovers, LibraryFolder, MediaCounts } from "@/types/libraryFolder";

export const libraryFoldersApi = {
  /** Every added folder with the video, image and audio libraries it holds. */
  getLibraryFolders: () => req<LibraryFolder[]>("/library-folders"),
  /** Folders that were removed but kept, waiting for Restore. */
  getRemovedLibraryFolders: () => req<LibraryFolder[]>("/library-folders?removed=true"),
  /** What a folder holds, before it is added. */
  previewLibraryFolder: (path: string) =>
    req<MediaCounts>(`/library-folders/preview?path=${encodeURIComponent(path)}`),
  /** Adds the folder as one library per kind; a 409 names the library that already covers it. */
  createLibraryFolder: (body: { path: string; kinds: CatalogueKind[] }) =>
    req<LibraryFolder>("/library-folders", { method: "POST", body: JSON.stringify(body) }),
  /** Renames a folder or sets where Observatory starts in it; an empty string clears a start. */
  updateLibraryFolder: (
    id: number,
    body: { name?: string; obs_media_start?: string; obs_audio_start?: string },
  ) =>
    req<LibraryFolder>(`/library-folders/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  /** The originals kept for each type of the folder; types with none are left out. */
  getLibraryFolderLeftovers: (id: number) =>
    req<KindLeftovers[]>(`/library-folders/${id}/leftovers`),
  /** Removes the folder's libraries. `keep` remembers the folder so Restore brings it back. */
  removeLibraryFolder: (id: number, opts: { keep: boolean; deleteLeftovers: boolean }) =>
    req<void>(`/library-folders/${id}?keep=${opts.keep}&delete_leftovers=${opts.deleteLeftovers}`, {
      method: "DELETE",
    }),
  restoreLibraryFolder: (id: number) =>
    req<LibraryFolder>(`/library-folders/${id}/restore`, { method: "POST" }),
  /** Forgets a removed folder for good. */
  forgetLibraryFolder: (id: number) =>
    req<void>(`/library-folders/${id}/data`, { method: "DELETE" }),
  /** Forgets one computed measurement for a type's files in a library or one of its folders. */
  deleteFolderMeasurement: (
    id: number,
    kind: CatalogueKind,
    measurement: Measurement,
    scope: ScopeOptions = {},
  ) => {
    const query = new URLSearchParams(scopeQuery(scope));
    query.set("kind", kind);
    return req<void>(`/library-folders/${id}/measurements/${measurement}?${query}`, {
      method: "DELETE",
    });
  },
};
