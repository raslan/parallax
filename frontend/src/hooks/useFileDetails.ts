import { useQuery } from "@tanstack/react-query";
import { fileDetailsApi, qk } from "@/lib/api";
import type { CatalogueKind } from "@/types/catalogue";

/** Read from the file each time it is asked for, because the file may have changed since. */
export function useFileDetails(kind: CatalogueKind, id: number) {
  return useQuery({
    queryKey: qk.fileDetails(kind, id),
    queryFn: () => fileDetailsApi.get(kind, id),
    staleTime: 0,
    gcTime: 0,
  });
}
