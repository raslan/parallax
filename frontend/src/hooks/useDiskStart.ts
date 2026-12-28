import { useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { diskListing, spelledPath } from "@/lib/diskListing";
import { parentPath } from "@/lib/path";

/** `initialPath`, or its nearest parent that opens. */
export function useDiskStart(initialPath: string, scannedOnly: boolean) {
  const client = useQueryClient();
  const { data, error } = useQuery({
    queryKey: qk.fsStart(initialPath, scannedOnly),
    queryFn: async () => {
      let path = initialPath;
      for (;;) {
        try {
          return spelledPath(path, await client.fetchQuery(diskListing(path, scannedOnly)));
        } catch (e) {
          const up = parentPath(path.replace(/\/+$/, ""));
          if (up === path) throw e;
          path = up;
        }
      }
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  return { start: data, startError: error ? getErrorMessage(error, "Cannot open folder") : "" };
}
