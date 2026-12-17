import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { useShowSettingsForm } from "@/hooks/useShowSettingsForm";
import { useYtdlpStatus } from "@/hooks/useYtdlpStatus";
import type { Show, ShowSettingsPatch } from "@/types/shows";

/** The settings form of one show, saving to the server, with the browsers it may impersonate. */
export function useShowSettings(showId: number, show: Show | undefined) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (patch: ShowSettingsPatch) => api.updateShow(showId, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.show(showId) }),
  });
  const form = useShowSettingsForm(show, (p) => save.mutate(p));
  const { impersonateTargets } = useYtdlpStatus();
  return { form, impersonateTargets };
}
