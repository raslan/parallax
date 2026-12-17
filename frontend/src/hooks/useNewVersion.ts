import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import type { ToolStatus } from "@/types/toolUpdates";

/** Whether the server's last check found a newer version of any of these tools. */
export function useNewVersion(...ids: ToolStatus["id"][]): boolean {
  const { data } = useQuery({
    queryKey: qk.toolUpdates(),
    queryFn: () => api.toolUpdates(),
    refetchInterval: 60_000,
  });
  return data?.tools.some((t) => t.update_available && ids.includes(t.id)) ?? false;
}
