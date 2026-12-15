import { req } from "./client";
import { scopeQuery, type ScopeOptions } from "./scopeQuery";
import type { AudioDuplicateCriteria } from "@/types/audioDuplicate";

export const audioDuplicatesApi = {
  findDuplicates: (libraryId: number, criteria: AudioDuplicateCriteria, opts: ScopeOptions = {}) =>
    req<{ job_id: number; message: string }>(
      `/audio-libraries/${libraryId}/find-duplicates${scopeQuery(opts)}`,
      { method: "POST", body: JSON.stringify(criteria) },
    ),
};
