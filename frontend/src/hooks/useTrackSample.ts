import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";

/** One track's sample, fetched only when asked for and dropped once nothing shows it. */
export function useTrackSample(path: string, version: string, track: number) {
  const query = useQuery({
    queryKey: qk.audioControlsSample(path, version, track),
    queryFn: ({ signal }) => api.getAudioControlsSample(path, track, signal),
    enabled: false,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  return {
    sample: query.data,
    loading: query.isFetching,
    error: query.error,
    listen: () => void query.refetch(),
  };
}
