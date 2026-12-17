import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { errorBody, getErrorMessage } from "@/lib/api/client";
import type { NewSourcePayload } from "@/types/shows";

/** The server's per-item refusals as `link -> message`, or null when the error is not one. */
function itemErrors(e: unknown, sources: NewSourcePayload[]): Record<string, string> | null {
  const detail = errorBody(e)?.detail;
  if (!Array.isArray(detail)) return null;
  const out: Record<string, string> = {};
  for (const item of detail as { loc?: unknown[]; msg?: unknown }[]) {
    const url = sources[Number(item?.loc?.[2])]?.url;
    if (url && typeof item.msg === "string") out[url] = item.msg;
  }
  return Object.keys(out).length ? out : null;
}

/** Saves the sources of the Add source form in one request: all of them or none. */
export function useAddShowSources(showId: number, onDone: () => void) {
  const qc = useQueryClient();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async (sources: NewSourcePayload[]) => {
      setErrors({});
      setFailure(null);
      try {
        return await api.addShowSourcesBulk(showId, sources);
      } catch (e) {
        const rows = itemErrors(e, sources);
        if (rows) setErrors(rows);
        else setFailure(getErrorMessage(e, "The sources could not be added"));
        throw e;
      }
    },
    meta: { skipErrorToast: true },
    onSuccess: onDone,
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const forget = () => {
    setErrors({});
    setFailure(null);
  };
  return { errors, failure, forget, add };
}
