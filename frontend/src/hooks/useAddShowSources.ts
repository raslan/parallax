import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { NewSourcePayload } from "@/types/shows";

/** Saves the sources of the Add source form one by one; a retry skips what already saved. */
export function useAddShowSources(showId: number, onDone: () => void) {
  const qc = useQueryClient();
  const [saved, setSaved] = useState<string[]>([]);
  const add = useMutation({
    mutationFn: async (v: { sources: NewSourcePayload[]; titles: Record<string, string> }) => {
      const todo = v.sources.filter((p) => !saved.includes(p.url));
      for (const [i, s] of todo.entries()) {
        try {
          await api.addShowSource(showId, s);
        } catch (e) {
          const name = v.titles[s.url] ?? s.url;
          toast.error(`Added ${i} of ${todo.length}. ${name} failed: ${getErrorMessage(e)}`);
          throw e;
        }
        setSaved((urls) => [...urls, s.url]);
      }
    },
    meta: { skipErrorToast: true },
    onSuccess: () => {
      setSaved([]);
      onDone();
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  return { saved, forgetSaved: () => setSaved([]), add };
}
