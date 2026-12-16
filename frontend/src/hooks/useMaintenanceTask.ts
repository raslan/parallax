import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";

/**
 * A maintenance task that lists on demand and deletes what is ticked. Nothing loads until Find is
 * pressed, and the list is never cached: it is always what is on disk now.
 * `remove` resolves with the keys it refused, and `after` reports the outcome to the user.
 */
export function useMaintenanceTask<Row, Result>({
  queryKey,
  list,
  keyOf,
  remove,
  after,
}: {
  queryKey: QueryKey;
  list: () => Promise<{ items: Row[] }>;
  keyOf: (row: Row) => string;
  remove: (keys: string[]) => Promise<Result>;
  after: (result: Result) => void;
}) {
  const queryClient = useQueryClient();
  const [searched, setSearched] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const found = useQuery({
    queryKey,
    queryFn: async () => (await list()).items,
    enabled: searched,
    staleTime: 0,
    gcTime: 0,
  });
  const rows = searched ? (found.data ?? null) : null;

  const find = () => {
    setTicked(new Set());
    if (searched) void found.refetch();
    else setSearched(true);
  };
  const tick = (key: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const tickAll = (on: boolean) => setTicked(new Set(on ? (rows ?? []).map(keyOf) : []));

  const deleting = useMutation({
    mutationFn: () => remove([...ticked]),
    onSuccess: (result) => {
      after(result);
      setTicked(new Set());
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  return {
    rows,
    searched,
    finding: found.isFetching,
    error: found.error,
    find,
    ticked,
    tick,
    tickAll,
    deleting: deleting.isPending,
    remove: () => deleting.mutate(),
  };
}
