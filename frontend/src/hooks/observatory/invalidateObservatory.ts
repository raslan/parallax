import type { QueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/api";

/**
 * Refetch what every Observatory view is built from after a change to favorites, names or covers,
 * or after a scan: your choices and the library's files, except waveforms and subtitle lists, which
 * depend only on the file, so a star must not download them again.
 */
export function invalidateObservatory(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: qk.observatory.data() }),
    qc.invalidateQueries({ queryKey: ["catalogue"] }),
  ]);
}
