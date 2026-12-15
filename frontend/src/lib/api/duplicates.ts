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
  deleteDuplicates: (id: number, file_ids: number[]) =>
    req<void>(`/libraries/${id}/duplicates`, {
      method: "DELETE",
      body: JSON.stringify({ file_ids }),
    }),
};
