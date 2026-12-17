import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { renumberTo, type SourceDraft } from "@/lib/editSource";
import type { ShowSource } from "@/types/shows";

/** The server's preview of renumbering the edited source's season, while the option is on. */
export function useSourceRenumberPreview(
  showId: number,
  source: ShowSource | null,
  draft: SourceDraft | null,
) {
  const to = source && draft ? renumberTo(source, draft) : null;
  const query = useQuery({
    queryKey: qk.showSourceRenumber(showId, source?.id ?? 0, to ?? 0),
    queryFn: () => api.showSourceRenumberPreview(showId, source?.id ?? 0, to ?? 0),
    enabled: to !== null,
    gcTime: 0,
    retry: false,
  });
  const found = to !== null ? query.data : undefined;
  const loading = to !== null && query.isFetching;
  return {
    to,
    found,
    loading,
    failed: to !== null && query.isError,
    /** Nothing to renumber, or the server's preview is in and has no refusal. */
    ready: to === null || (found !== undefined && found.refusal === null && !loading),
  };
}
