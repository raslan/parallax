import { originalsApi, qk } from "@/lib/api";
import type { OriginalsMedia, OriginalsSummary, RestoreBatchResult } from "@/types/original";

/** What the shared Originals page needs for one media kind: its words and its calls. */
export interface OriginalsKind {
  title: string;
  subtitle: string;
  /** Absent for audio, which has no picture. */
  thumbnailUrl?: (id: number) => string;
  listKey: () => readonly unknown[];
  list: () => Promise<OriginalsSummary>;
  restore: (id: number, numbered: boolean) => Promise<unknown>;
  restoreBatch: (ids: number[], numbered: boolean) => Promise<RestoreBatchResult>;
  deleteFile: (id: number) => Promise<unknown>;
  deleteUnrecorded: (path: string) => Promise<unknown>;
  deleteLibraryOriginals: (libraryId: number) => Promise<unknown>;
}

export function originalsKind(
  media: OriginalsMedia,
  title: string,
  subtitle: string,
): OriginalsKind {
  return {
    title,
    subtitle,
    thumbnailUrl: media === "audio" ? undefined : originalsApi.thumbnailUrl,
    listKey: () => qk.originals(media),
    list: () => originalsApi.list(media),
    restore: originalsApi.restore,
    restoreBatch: (ids, numbered) => originalsApi.restoreBatch(media, ids, numbered),
    deleteFile: originalsApi.deleteFile,
    deleteUnrecorded: (path) => originalsApi.deleteUnrecorded(media, path),
    deleteLibraryOriginals: (libraryId) => originalsApi.deleteLibraryOriginals(media, libraryId),
  };
}
