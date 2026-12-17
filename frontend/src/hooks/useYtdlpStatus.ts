import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { useNewVersion } from "@/hooks/useNewVersion";

export function useYtdlpStatus() {
  const queryClient = useQueryClient();
  const [updating, setUpdating] = useState(false);
  const newVersion = useNewVersion("ytdlp", "node");

  const { data: ytdlpInfo } = useQuery({
    queryKey: qk.ytdlpInfo(),
    queryFn: () => api.ytdlpInfo(),
  });

  const { data: impTargets } = useQuery({
    queryKey: qk.ytdlpImpersonateTargets(),
    queryFn: () => api.ytdlpImpersonateTargets(),
    enabled: !!ytdlpInfo?.installed,
  });

  const update = async () => {
    setUpdating(true);
    try {
      const { message } = await api.ytdlpUpdate();
      toast.success(message);
      await queryClient.invalidateQueries({ queryKey: qk.ytdlpInfo() });
      await queryClient.invalidateQueries({ queryKey: qk.ytdlpImpersonateTargets() });
      await queryClient.invalidateQueries({ queryKey: qk.toolUpdates() });
    } catch (e) {
      toast.error(getErrorMessage(e, "Update failed"));
    } finally {
      setUpdating(false);
    }
  };

  return {
    missing: ytdlpInfo ? !ytdlpInfo.installed : false,
    version: ytdlpInfo?.version ?? null,
    impersonateTargets: impTargets?.targets ?? [],
    newVersion,
    updating,
    update,
  };
}
