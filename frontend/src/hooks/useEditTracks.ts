import { useMemo, useState } from "react";
import {
  alignEdit,
  applyRule,
  changesFor,
  groupFiles,
  refill,
  type AllRule,
  type GroupEdit,
  type TrackGroup,
} from "@/lib/audioTracks";
import type { FileDetails } from "@/types/organize";

const NO_RULE: AllRule = { defaultLanguage: null, keepOnly: null, combineAll: false };

type Made = Record<string, { keys: string[]; edit: GroupEdit }>;

export function useEditTracks(
  files: { path: string }[],
  details: Record<string, FileDetails | null>,
) {
  const [open, setOpen] = useState(false);
  const [rule, setRule] = useState(NO_RULE);
  const [made, setMade] = useState<Made>({});
  const [error, setError] = useState<string | null>(null);
  const groups = useMemo(
    () =>
      groupFiles(
        files.map((f) => ({
          path: f.path,
          version: details[f.path]?.version ?? "",
          tracks: details[f.path]?.audio_tracks ?? [],
        })),
      ),
    [files, details],
  );

  const { edits, without } = useMemo(() => {
    // Made against the keys' order at the time, which the selection can change.
    const kept = Object.fromEntries(
      groups.flatMap((g) => {
        const own = made[g.id];
        return own ? [[g.id, alignEdit(own.keys, own.edit, g.keys)]] : [];
      }),
    );
    const filled = applyRule(groups, kept, rule);
    return { edits: { ...filled.edits, ...kept }, without: filled.without };
  }, [groups, made, rule]);

  const close = () => {
    setOpen(false);
    setRule(NO_RULE);
    setMade({});
    setError(null);
  };
  // Nothing left to edit (the selection was cleared, or the folder changed).
  if (open && files.length === 0) close();

  const setEdit = (group: TrackGroup, edit: GroupEdit) => {
    const next = refill(group, edits[group.id]!, edit, rule);
    setMade((m) => ({ ...m, [group.id]: { keys: group.keys, edit: next } }));
  };

  const changeRule = (next: AllRule) => {
    const filled = applyRule(groups, edits, next).edits;
    setMade(Object.fromEntries(groups.map((g) => [g.id, { keys: g.keys, edit: filled[g.id]! }])));
    setRule(next);
  };

  const changes = groups.flatMap((g) => changesFor(g, edits[g.id]!));
  const changed = new Set(changes.map((c) => c.path));

  return {
    open,
    show: () => setOpen(true),
    close,
    groups,
    edits,
    setEdit,
    rule,
    changeRule,
    /** Files a chosen language leaves alone, less those since changed by hand. */
    without: without.filter((path) => !changed.has(path)),
    changes,
    error,
    setError,
  };
}
