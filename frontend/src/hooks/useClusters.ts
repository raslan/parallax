import { useMemo } from "react";
import { useWorkerRequest } from "@/hooks/useWorkerRequest";

/**
 * Groups `files` by `criteria` in a worker. While that is being worked out the groups are still
 * the last ones, made from other files or criteria: `isComputing` is then true, and `groupedBy`
 * says which criteria the shown groups are of.
 */
export function useClusters<File, Criteria, Group>(
  createWorker: () => Worker,
  files: File[],
  criteria: Criteria,
  empty: Group[],
) {
  const request = useMemo(() => ({ files, criteria }), [files, criteria]);
  const { response, answered, pending } = useWorkerRequest<
    { requestId: number; files: File[]; criteria: Criteria },
    { requestId: number; groups: Group[] }
  >(createWorker, request, { initialPending: false });
  return {
    groups: response?.groups ?? empty,
    groupedBy: answered?.criteria ?? criteria,
    // `pending` follows a render after the change.
    isComputing: pending || (answered !== null && answered !== request),
  };
}
