import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { qk } from "@/lib/api";

/** Longest the page may lag a change on disk; changes inside the window share one re-read. */
export const LIVE_CATALOGUE_WINDOW_MS = 4000;

/**
 * Keeps a browse page's catalogue rows current: when files change in the library (or any library
 * of the kind, with `libraryId` null), the rows are read again, at most once per window. A job
 * that writes every file it touches (a measurement run) would otherwise re-download the whole
 * catalogue on every tick of the change stream.
 */
export function useLiveCatalogue(
  kind: "video" | "image" | "audio",
  libraryId: number | null | undefined,
) {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLiveFiles(kind, libraryId, () => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: qk.observatory.data() });
      // Audio Compress asks the server which of a library's files are above its target.
      if (kind === "audio") void queryClient.invalidateQueries({ queryKey: ["audio-files"] });
    }, LIVE_CATALOGUE_WINDOW_MS);
  });

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
}
