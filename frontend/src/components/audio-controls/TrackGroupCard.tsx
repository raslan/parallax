import { useState } from "react";
import { ChevronRight, Circle, CircleDot } from "lucide-react";
import { DetectLanguage } from "@/components/audio-controls/DetectLanguage";
import { TrackSample } from "@/components/audio-controls/TrackSample";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDetectLanguage } from "@/hooks/useDetectLanguage";
import { useTrackSample } from "@/hooks/useTrackSample";
import { getErrorMessage } from "@/lib/api/client";
import {
  editError,
  editSummary,
  groupTitle,
  languageChoices,
  pickedDefault,
  resultLabels,
  verdictLabel,
  type DetectionVerdict,
  type GroupEdit,
  type TrackGroup,
} from "@/lib/audioTracks";
import { baseName } from "@/lib/path";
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

function LanguageRow({
  group,
  edit,
  k,
  verdict,
  onChange,
}: {
  group: TrackGroup;
  edit: GroupEdit;
  k: number;
  /** What Detect language heard on this track. */
  verdict: DetectionVerdict | undefined;
  onChange: (edit: GroupEdit) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">Language</span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
        <Select
          // A select value cannot be empty, so "own" is the tag the track already has.
          value={edit.languages[k] ?? "own"}
          onValueChange={(code) => {
            const languages = group.keys.map((_, i) => edit.languages[i] ?? null);
            languages[k] = code === "own" ? null : code;
            onChange({ ...edit, languages });
          }}
          disabled={edit.actions[k] === "remove"}
        >
          <SelectTrigger
            aria-label={`Language of ${group.labels[k]!}`}
            className="h-8 w-40 pointer-coarse:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {languageChoices(group.keys[k]!, edit.languages[k]).map((c) => (
              <SelectItem key={c.code ?? "own"} value={c.code ?? "own"}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {verdict && (
          <span role="status" className="text-xs text-muted-foreground">
            {verdictLabel(verdict)}
          </span>
        )}
      </span>
    </div>
  );
}

function TrackRow({
  group,
  edit,
  k,
  file,
  verdict,
  onChange,
}: {
  group: TrackGroup;
  edit: GroupEdit;
  k: number;
  /** The file Listen samples. */
  file: TrackGroup["files"][number];
  verdict: DetectionVerdict | undefined;
  onChange: (edit: GroupEdit) => void;
}) {
  const { sample, loading, error, listen } = useTrackSample(
    file.path,
    file.version,
    file.ordinals[k]!,
  );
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
        <span className="ml-auto flex items-center gap-3">
          {sample?.silent && (
            <span role="status" className="text-xs text-muted-foreground">
              Silent in this file
            </span>
          )}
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
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <TrackSample
          // Another file's sample is another tap's to start.
          key={`${file.path}|${file.version}`}
          label={label}
          sample={sample}
          loading={loading}
          onListen={listen}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-400 wrap-anywhere">
          {getErrorMessage(error, "This track could not be played")}
        </p>
      )}
      <LanguageRow group={group} edit={edit} k={k} verdict={verdict} onChange={onChange} />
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
  const [from, setFrom] = useState("");
  // Held here, so closing the group does not end it.
  const detection = useDetectLanguage(group, edit, onChange);
  // The picked file can leave the selection.
  const file = group.files.find((f) => f.path === from) ?? group.files[0]!;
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
        <div className="flex items-center justify-between gap-2 pb-2">
          <span className="shrink-0 text-xs text-muted-foreground">Sample from</span>
          <Select value={file.path} onValueChange={setFrom}>
            <SelectTrigger
              aria-label="Sample from"
              className="h-8 w-64 min-w-0 pointer-coarse:h-11 [&>span]:break-all"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-w-[90vw]">
              {group.files.map((f) => (
                <SelectItem key={f.path} value={f.path} className="wrap-anywhere">
                  {baseName(f.path)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {group.keys.map((key, k) => (
          <TrackRow
            key={key}
            group={group}
            edit={edit}
            k={k}
            file={file}
            verdict={detection.verdicts?.get(key)}
            onChange={onChange}
          />
        ))}
        <DetectLanguage
          detection={detection}
          nothingKept={edit.actions.every((a) => a === "remove")}
        />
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
