import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";

/** One track's sample, fetched only when asked for and kept until the page drops it. A request
 * still running when its row goes is aborted, which ends the server's run. */
export function useTrackSample(path: string, version: string, track: number) {
  const query = useQuery({
    queryKey: qk.audioControlsSample(path, version, track),
    queryFn: ({ signal }) => api.getAudioControlsSample(path, track, signal),
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
  return {
    sample: query.data,
    loading: query.isFetching,
    error: query.error,
    listen: () => void query.refetch(),
  };
}
