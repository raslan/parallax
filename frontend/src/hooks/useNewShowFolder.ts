import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { api, qk } from "@/lib/api";

/** The folder a new show would get, from the server, which owns the rule for the name. */
export function useNewShowFolder(name: string, baseDir: string) {
  const wanted = useDebouncedValue(name.trim(), 250);
  const preview = useQuery({
    queryKey: qk.newShowFolder(wanted, baseDir),
    queryFn: () => api.newShowFolder(wanted, baseDir),
    enabled: wanted !== "" && baseDir !== "",
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const asked = name.trim() !== "" && wanted !== "";
  return {
    preview: asked ? preview.data : undefined,
    settled: wanted === name.trim() && !preview.isPlaceholderData,
    failed: asked && preview.isError,
  };
}
