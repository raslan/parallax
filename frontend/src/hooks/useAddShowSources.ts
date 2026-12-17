import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { errorBody, getErrorMessage } from "@/lib/api/client";
import type { NewSourcePayload } from "@/types/shows";

/** The server's refusals split into `link -> message` rows and the messages that match no row. */
function itemErrors(e: unknown, sources: NewSourcePayload[]) {
  const detail = errorBody(e)?.detail;
  if (!Array.isArray(detail)) return null;
  const rows: Record<string, string> = {};
  const rest: string[] = [];
  for (const item of detail as { loc?: unknown[]; msg?: unknown }[]) {
    if (typeof item?.msg !== "string") continue;
    const url = sources[Number(item.loc?.[2])]?.url;
    if (url) rows[url] = item.msg;
    else rest.push(item.msg);
  }
  return { rows, rest };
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
        const found = itemErrors(e, sources);
        if (found) setErrors(found.rows);
        if (!found || found.rest.length || !Object.keys(found.rows).length)
          setFailure(
            found?.rest.join("; ") || getErrorMessage(e, "The sources could not be added"),
          );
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
  const clearError = (url: string) =>
    setErrors((rows) => {
      if (!(url in rows)) return rows;
      const { [url]: _gone, ...rest } = rows;
      return rest;
    });
  return { errors, failure, forget, clearError, add };
}
