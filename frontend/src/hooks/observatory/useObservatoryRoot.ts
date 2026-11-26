import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** The configured Observatory root; `root` is null until one is chosen. */
export function useObservatoryRoot() {
  return useQuery({
    queryKey: qk.observatory.root(),
    queryFn: () => observatoryApi.root(),
  });
}
