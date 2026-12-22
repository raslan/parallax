import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, languageModelApi, qk } from "@/lib/api";
import { isConflict } from "@/lib/api/client";
import {
  detectionVerdict,
  withSuggestions,
  type DetectionVerdict,
  type GroupEdit,
  type TrackGroup,
} from "@/lib/audioTracks";
import type { Detection } from "@/types/audioControls";

/** The most tracks the server takes in one request. */
const CHUNK = 10;

/** Which files an answer is about, in any order: a changed selection or file makes it stale. */
const scopeOf = (group: TrackGroup) =>
  group.files
    .map((f) => `${f.path}\u0000${f.version}`)
    .sort()
    .join("\u0001");

const chosenFor = (group: TrackGroup, edit: GroupEdit, key: string) =>
  edit.languages[group.keys.indexOf(key)] ?? null;

/** Hears every kept track of every file in the group and prefills the languages the files agree
 * on. Nothing is written until the edit is applied. */
export function useDetectLanguage(
  group: TrackGroup,
  edit: GroupEdit,
  onChange: (edit: GroupEdit) => void,
) {
  const qc = useQueryClient();
  const model = useQuery({
    queryKey: qk.languageModel(),
    queryFn: () => languageModelApi.get(),
    // It is installed on another page.
    refetchOnMount: "always",
  });

  // Listening takes a while: the answer lands on the edit and files as they are by then.
  const latest = useRef({ group, edit, onChange });
  useLayoutEffect(() => {
    latest.current = { group, edit, onChange };
  });
  const request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  const detect = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: async () => {
      const controller = new AbortController();
      request.current = controller;
      const { group: asked, edit: made } = latest.current;
      const keys = asked.keys.flatMap((key, k) =>
        made.actions[k] === "remove" ? [] : [{ key, k }],
      );
      const items = keys.flatMap(({ k }) =>
        asked.files.map((f) => ({ path: f.path, track: f.ordinals[k]! })),
      );
      const results: Detection[] = [];
      for (let i = 0; i < items.length; i += CHUNK) {
        setProgress({ done: i, total: items.length });
        const chunk = items.slice(i, i + CHUNK);
        results.push(...(await api.detectAudioLanguages(chunk, controller.signal)).results);
        controller.signal.throwIfAborted();
      }
      const count = asked.files.length;
      const verdicts = new Map<string, DetectionVerdict>(
        keys.map(({ key }, n) => [
          key,
          detectionVerdict(results.slice(n * count, (n + 1) * count)),
        ]),
      );
      return { asked, made, verdicts };
    },
    onSuccess: ({ asked, made, verdicts }) => {
      const now = latest.current;
      if (scopeOf(now.group) !== scopeOf(asked)) return;
      const suggested = new Map(
        [...verdicts].flatMap(([key, v]) => {
          // A language picked by hand while this was listening stands.
          const picked = chosenFor(now.group, now.edit, key) !== chosenFor(asked, made, key);
          return v.language && !picked ? [[key, v.language] as const] : [];
        }),
      );
      if (suggested.size > 0) now.onChange(withSuggestions(now.group, now.edit, suggested));
    },
    onError: (error) => {
      // The model was removed since the page asked.
      if (isConflict(error)) void qc.invalidateQueries({ queryKey: qk.languageModel() });
    },
  });

  // A request about other files, or from a card that has gone, is nobody's to wait for.
  const scope = scopeOf(group);
  const { reset } = detect;
  useEffect(
    () => () => {
      request.current?.abort();
      reset();
    },
    [scope, reset],
  );

  return {
    model: model.data,
    /** Not yet known whether the model is there. */
    checking: model.isPending,
    run: () => detect.mutate(),
    running: detect.isPending,
    progress,
    error: detect.isPending ? null : detect.error,
    verdicts:
      detect.data && scopeOf(detect.data.asked) === scope ? detect.data.verdicts : undefined,
  };
}
