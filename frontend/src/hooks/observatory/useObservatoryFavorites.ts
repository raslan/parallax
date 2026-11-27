import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Every favorite of one library, including ones whose file has gone missing. Idle while `rootId` is null. */
export function useObservatoryFavorites(rootId: number | null) {
  return useQuery({
    queryKey: qk.observatory.favorites(rootId),
    queryFn: rootId === null ? skipToken : () => observatoryApi.favorites(rootId),
  });
}
