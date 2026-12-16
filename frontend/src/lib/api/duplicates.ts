import { req } from "./client";
import { scopeQuery, type ScopeOptions } from "./scopeQuery";
import type { DuplicateCriteria } from "@/types/duplicate";

export const duplicatesApi = {
  findDuplicates: (id: number, criteria: DuplicateCriteria, opts: ScopeOptions = {}) =>
    req<{ job_id: number; message: string }>(
      `/libraries/${id}/find-duplicates${scopeQuery(opts)}`,
      {
        method: "POST",
        body: JSON.stringify(criteria),
      },
    ),
  /** Measure Compression Estimators for the files of a library (or a folder of it) that have none. */
  measureEstimators: (id: number, opts: ScopeOptions = {}) =>
    req<{ job_id: number; message: string }>(
      `/libraries/${id}/measure-estimators${scopeQuery(opts)}`,
      { method: "POST" },
    ),
  /** Make the thumbnails the videos of a library (or a folder of it) are missing. */
  warmThumbnails: (id: number, opts: ScopeOptions = {}) =>
    req<{ job_id: number; message: string }>(
      `/libraries/${id}/warm-thumbnails${scopeQuery(opts)}`,
      { method: "POST" },
    ),
  deleteDuplicates: (id: number, file_ids: number[]) =>
    req<void>(`/libraries/${id}/duplicates`, {
      method: "DELETE",
      body: JSON.stringify({ file_ids }),
    }),
};
