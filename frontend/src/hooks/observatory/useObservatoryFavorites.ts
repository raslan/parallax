import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Every favorite, including ones whose file has gone missing. `rootId` undefined = the first folder. */
export function useObservatoryFavorites(rootId?: number) {
  return useQuery({
    queryKey: qk.observatory.favorites(rootId),
    queryFn: () => observatoryApi.favorites(rootId),
  });
}
