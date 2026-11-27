import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

const SCAN_POLL_MS = 5000;

/**
 * Every live Observatory library. While any of them is scanning the list is read again every 5 s
 * (the interval Parallax's library page uses), and the poll stops when none is.
 */
export function useRoots() {
  return useQuery({
    queryKey: qk.observatory.roots(),
    queryFn: () => observatoryApi.roots(),
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.scanActive) ? SCAN_POLL_MS : false,
  });
}
