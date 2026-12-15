import { errorBody, httpStatus, req } from "./client";
import type {
  NameTaken,
  OriginalsMedia,
  OriginalsSummary,
  RestoreBatchResult,
} from "@/types/original";

const body = (value: object) => JSON.stringify(value);

export const originalsApi = {
  list: (kind: OriginalsMedia, libraryId?: number) =>
    req<OriginalsSummary>(
      `/originals?kind=${kind}${libraryId === undefined ? "" : `&library_id=${libraryId}`}`,
    ),
  restore: (id: number, numbered: boolean) =>
    req<{ message: string; path: string }>(`/originals/${id}/restore`, {
      method: "POST",
      body: body({ numbered }),
    }),
  restoreBatch: (kind: OriginalsMedia, ids: number[], numbered: boolean) =>
    req<RestoreBatchResult>(`/originals/restore-batch?kind=${kind}`, {
      method: "POST",
      body: body({ ids, numbered }),
    }),
  deleteFile: (id: number) => req<void>(`/originals/${id}`, { method: "DELETE" }),
  deleteUnrecorded: (kind: OriginalsMedia, path: string) =>
    req<void>("/originals/unrecorded", { method: "DELETE", body: body({ kind, path }) }),
  thumbnailUrl: (id: number) => `/api/originals/${id}/thumbnail`,

  deleteLibraryOriginals: (kind: OriginalsMedia, libraryId: number) =>
    req<void>(`/originals/library/${libraryId}?kind=${kind}`, { method: "DELETE" }),
};

/** The names a refused restore carries, or null when `e` is any other failure. */
export function nameTaken(e: unknown): NameTaken | null {
  const detail = errorBody(e)?.detail as Partial<NameTaken> | string | undefined;
  if (httpStatus(e) !== 409 || typeof detail !== "object") return null;
  return detail.name && detail.suggestion
    ? { name: detail.name, suggestion: detail.suggestion }
    : null;
}
