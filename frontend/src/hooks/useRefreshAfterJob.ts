import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { endedJobIds, subscribeJobFiles } from "@/lib/jobFilesStore";

/** Rereads `keys` when a job of `type` ends; the jobs feed itself rereads only the catalogue. */
export function useRefreshAfterJob(type: string, keys: readonly QueryKey[]) {
  const queryClient = useQueryClient();
  const { data: jobs = [] } = useQuery({ queryKey: qk.jobs(), queryFn: () => api.getJobs() });
  const ended = useSyncExternalStore(subscribeJobFiles, endedJobIds);
  const done = jobs.filter((j) => j.type === type && ended.includes(j.id)).length;
  const seen = useRef(done);
  useEffect(() => {
    if (done > seen.current) {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
    }
    seen.current = done;
  }, [done, keys, queryClient]);
}
