import { useState } from "react";
import { ChevronRight, Circle, CircleDot } from "lucide-react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  editError,
  editSummary,
  groupTitle,
  pickedDefault,
  resultLabels,
  type GroupEdit,
  type TrackGroup,
} from "@/lib/audioTracks";
import { cn } from "@/lib/utils";

const ACTIONS = [
  { value: "keep", label: "Keep" },
  { value: "remove", label: "Remove" },
  { value: "combine", label: "Combine" },
] as const;

const CODEC_NAMES: Record<string, string> = { opus: "Opus", vorbis: "Vorbis" };
const codecName = (codec: string | null) =>
  codec ? (CODEC_NAMES[codec] ?? codec.toUpperCase()) : "Unknown codec";

const CHANNEL_NAMES: Record<number, string> = { 1: "1.0", 2: "2.0", 6: "5.1", 8: "7.1" };
const channelName = (n: number | null) => (n ? (CHANNEL_NAMES[n] ?? `${n} ch`) : "? ch");

function described(group: TrackGroup, k: number) {
  const tracks = group.files.map((f) => f.tracks[f.ordinals[k]!]!);
  const all = (names: string[]) => [...new Set(names)].join(", ");
  return {
    codecs: all(tracks.map((t) => codecName(t.codec))),
    channels: all(tracks.map((t) => channelName(t.channels))),
  };
}

function variesNote(group: TrackGroup) {
  const inOrder = (f: TrackGroup["files"][number]) => f.ordinals.every((o, i) => o === i);
  const all = (field: "codecs" | "channels") =>
    [...new Set(group.keys.flatMap((_, k) => described(group, k)[field].split(", ")))].join(", ");
  const notes = group.varies.map((what) => {
    if (what === "order")
      return `order differs in ${group.files.filter((f) => !inOrder(f)).length}`;
    return what === "codec" ? `codecs ${all("codecs")}` : `channels ${all("channels")}`;
  });
  const text = notes.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function TrackRow({
  group,
  edit,
  k,
  onChange,
}: {
  group: TrackGroup;
  edit: GroupEdit;
  k: number;
  onChange: (edit: GroupEdit) => void;
}) {
  const label = group.labels[k]!;
  const { codecs, channels } = described(group, k);
  const removed = edit.actions[k] === "remove";
  const current = group.files.every((f) => f.tracks[f.ordinals[k]!]!.default);
  // The mixed tracks share one Default, the combined track's, on the first of their rows.
  const combined = edit.actions[k] === "combine";
  const showDefault = !combined || edit.actions.indexOf("combine") === k;
  const picked = combined ? pickedDefault(edit) === "master" : edit.defaultKey === k;
  const Mark = picked ? CircleDot : Circle;
  return (
    <div className="space-y-1.5 border-t py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn("min-w-0 wrap-anywhere", removed && "text-muted-foreground")}>
          {label}
          {current && (
            <>
              <span aria-hidden> ★</span>
              <span className="sr-only"> (default now)</span>
            </>
          )}{" "}
          <span className="text-xs text-muted-foreground">
            · {codecs} · {channels}
          </span>
        </span>
        {showDefault && (
          <button
            type="button"
            aria-pressed={picked}
            aria-label={`Default: ${combined ? "combined track" : label}`}
            disabled={removed}
            // A second click takes the pick back, leaving each file's default as it is.
            onClick={() =>
              onChange({ ...edit, defaultKey: picked ? null : combined ? "master" : k })
            }
            className={cn(
              "flex items-center gap-1.5 rounded-sm text-xs pointer-coarse:min-h-11 disabled:opacity-40",
              picked ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Mark className="h-4 w-4" aria-hidden />
            Default
          </button>
        )}
      </div>
      <ChoiceGroup
        label={`Keep, remove or combine ${label}`}
        value={edit.actions[k]}
        options={ACTIONS}
        onChange={(action) => {
          const actions = group.keys.map((_, i) => (i === k ? action : edit.actions[i]!));
          const gone =
            (action === "remove" && edit.defaultKey === k) ||
            (edit.defaultKey === "master" && !actions.includes("combine"));
          onChange({ ...edit, actions, defaultKey: gone ? null : edit.defaultKey });
        }}
      />
    </div>
  );
}

export function TrackGroupCard({
  group,
  edit,
  defaultOpen,
  onChange,
}: {
  group: TrackGroup;
  edit: GroupEdit;
  defaultOpen: boolean;
  onChange: (edit: GroupEdit) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const count = group.files.length;
  const error = editError(group, edit);
  const summary = editSummary(group, edit);
  // An open by-position group shows only that it is one, as the wireframe draws it.
  const note = summary || (open ? "" : "no changes");
  const showNote = error !== null || !(open && group.byPosition);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="shrink-0 rounded-lg border bg-card">
      <CollapsibleTrigger className="flex w-full items-start gap-1.5 rounded-lg px-3 py-2.5 text-left text-sm pointer-coarse:min-h-11">
        <ChevronRight
          className={cn("mt-0.5 h-4 w-4 shrink-0 transition-transform", open && "rotate-90")}
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-medium wrap-anywhere">
            {count === 1 ? "1 file" : `${count.toLocaleString()} files`} · {groupTitle(group)}
          </span>
          {group.byPosition && (
            <span className="text-xs text-muted-foreground">matched by position</span>
          )}
          {showNote && (
            <span
              className={cn(
                "text-xs wrap-anywhere",
                error ? "text-red-400" : summary ? "text-primary" : "text-muted-foreground",
              )}
            >
              {error ?? note}
            </span>
          )}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3 text-sm">
        {group.varies.length > 0 && (
          <p className="pb-2 text-xs text-muted-foreground">{variesNote(group)}</p>
        )}
        {group.keys.map((key, k) => (
          <TrackRow key={key} group={group} edit={edit} k={k} onChange={onChange} />
        ))}
        {!error && (
          <p className="flex flex-wrap justify-between gap-x-3 border-t pt-2 text-xs">
            <span className="text-muted-foreground">After:</span>
            <span className="min-w-0 wrap-anywhere">{resultLabels(group, edit).join(" · ")}</span>
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
