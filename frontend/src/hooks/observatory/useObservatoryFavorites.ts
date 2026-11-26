import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Every favorite, including ones whose file has gone missing. */
export function useObservatoryFavorites() {
  return useQuery({
    queryKey: qk.observatory.favorites(),
    queryFn: () => observatoryApi.favorites(),
  });
}
