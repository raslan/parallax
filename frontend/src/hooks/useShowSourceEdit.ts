import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { api, qk } from "@/lib/api";
import { useSourceRenumberPreview } from "@/hooks/useSourceRenumberPreview";
import { renumberSummary } from "@/lib/showMove";
import { checkDraft, draftOf, previewAsk, type SourceDraft } from "@/lib/editSource";
import type { Show, ShowSource, SourceChanges } from "@/types/shows";

const savedMessage = (changes: SourceChanges) =>
  changes.move_existing
    ? "Source updated and its season renumbered. Other changes apply from the next sync."
    : "Source updated. The changes apply from the next sync.";

/** The edit-source flow: the source being edited, its draft, the change preview and the save. */
export function useShowSourceEdit(
  showId: number,
  show: Show | undefined,
  pickEpisodes: (ids: number[], on: boolean) => void,
) {
  const seasonsInUse = show?.season_numbers_in_use ?? [];
  const qc = useQueryClient();
  const confirm = useConfirm();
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
  const renumber = useSourceRenumberPreview(showId, editing, draft);
  const save = useMutation({
    mutationFn: (v: { sourceId: number; changes: SourceChanges }) =>
      api.updateShowSource(showId, v.sourceId, v.changes),
    onSuccess: (_, v) => {
      toast.success(savedMessage(v.changes));
      close();
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const { changes, clash, invalid } = checkDraft(editing, draft, seasonsInUse);
  const send = async () => {
    if (!editing) return;
    if (renumber.found && renumber.to !== null) {
      const ok = await confirm({
        title: `Rename Season ${renumber.found.season} to Season ${renumber.to}?`,
        description: renumberSummary(renumber.found),
        confirmText: "Rename season",
      });
      if (!ok) return;
    }
    save.mutate({ sourceId: editing.id, changes });
  };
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
      renumber: renumber.found,
      renumberLoading: renumber.loading,
      renumberFailed: renumber.failed,
      clash,
      numberInvalid: invalid,
      canSave:
        Object.keys(changes).length > 0 && !clash && !invalid && renumber.ready && !save.isPending,
      saving: save.isPending,
      onCancel: close,
      onSave: () => void send(),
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
