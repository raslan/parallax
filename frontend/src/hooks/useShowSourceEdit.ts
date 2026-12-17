import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import {
  changesOf,
  draftOf,
  numberValid,
  previewAsk,
  seasonClash,
  type SourceDraft,
} from "@/lib/editSource";
import type { Show, ShowSource } from "@/types/shows";

/** The edit-source flow: the source being edited, its draft, the change preview and the save. */
export function useShowSourceEdit(
  showId: number,
  show: Show | undefined,
  pickEpisodes: (ids: number[], on: boolean) => void,
) {
  const seasonsInUse = show?.season_numbers_in_use ?? [];
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ShowSource | null>(null);
  const [draft, setDraft] = useState<SourceDraft | null>(null);
  const close = () => {
    setEditing(null);
    setDraft(null);
  };
  const ask = editing && draft ? previewAsk(editing, draft) : { shorts: null, live: null };
  const asking = ask.shorts !== null || ask.live !== null;
  const preview = useQuery({
    queryKey: qk.showSourceChange(showId, editing?.id ?? 0, ask.shorts, ask.live),
    queryFn: () => api.showSourceChangePreview(showId, editing?.id ?? 0, ask),
    enabled: editing !== null && asking,
    gcTime: 0,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (v: { sourceId: number; changes: ReturnType<typeof changesOf> }) =>
      api.updateShowSource(showId, v.sourceId, v.changes),
    onSuccess: () => {
      toast.success("Source updated. The changes apply from the next sync.");
      close();
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const changes = editing && draft ? changesOf(editing, draft) : {};
  const clash = editing && draft ? seasonClash(editing, draft, seasonsInUse) : false;
  const invalid = editing && draft ? !numberValid(editing, draft) : false;
  return {
    start: (source: ShowSource) => {
      setEditing(source);
      setDraft(draftOf(source));
    },
    dialog: {
      source: editing,
      draft,
      onDraft: setDraft,
      preview: preview.data,
      previewLoading: asking && preview.isFetching,
      previewFailed: asking && preview.isError,
      clash,
      numberInvalid: invalid,
      canSave: Object.keys(changes).length > 0 && !clash && !invalid && !save.isPending,
      saving: save.isPending,
      onCancel: close,
      onSave: () => {
        if (editing) save.mutate({ sourceId: editing.id, changes });
      },
      onSelect: (ids: number[]) => {
        pickEpisodes(ids, true);
        toast.success(
          `Selected ${ids.length} ${ids.length === 1 ? "episode" : "episodes"} in the list.`,
        );
        close();
      },
    },
  };
}
