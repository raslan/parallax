import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

const SCAN_POLL_MS = 2000;

/**
 * The configured Observatory root; `root` is null until one is chosen. While a scan runs it is
 * read again every 2 s, and the poll stops when `scanActive` turns false.
 */
export function useObservatoryRoot() {
  return useQuery({
    queryKey: qk.observatory.root(),
    queryFn: () => observatoryApi.root(),
    refetchInterval: (query) => (query.state.data?.scanActive ? SCAN_POLL_MS : false),
  });
}
