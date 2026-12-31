import { useState, type ReactNode } from "react";
import { Check, Clock, Loader2, Minus, TriangleAlert, Undo2 } from "lucide-react";
import { TapHint } from "@/components/TapHint";
import { useFileJob } from "@/hooks/useFileJob";
import { isBusy } from "@/lib/jobFilesStore";
import { doingWord } from "@/lib/jobWords";
import { estimateLabel } from "@/lib/compressEstimate";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CatalogueKind } from "@/types/catalogue";
import type { FileJob } from "@/types/jobFile";

/** Draws a file with what a job is doing to it, redrawing only this file as the job goes on. */
export function WithFileJob({
  kind,
  file,
  children,
}: {
  kind: CatalogueKind;
  file: { id: number; path: string };
  children: (job: FileJob | undefined) => ReactNode;
}) {
  return children(useFileJob(kind, file.id, file.path));
}

const percent = (job: FileJob) => Math.round((job.progress ?? 0) * 100);

/** Jobs that make another file, for which the sizes before and after say nothing. */
const MADE: Record<string, string> = { image_upscale: "Upscaled", splice_merge: "Merged" };

/** "-74%" for a file that changed size, "Done" for one that hardly did. */
function outcome(job: FileJob): [text: string, tone: string] {
  const { before, after } = job;
  const label = after && !MADE[job.type] && estimateLabel(after.size, before.size);
  if (label && label.tone === "grow") return [label.text, "text-red-400"];
  return [label && label.tone === "shrink" ? label.text : "Done", "text-green-400"];
}

/** A job's state in a word, for a card's corner. */
export function FileJobBadge({ job, className }: { job: FileJob; className?: string }) {
  const [Icon, text, tone] = {
    queued: [Clock, "Queued", "text-white/80"] as const,
    running: [Loader2, `${percent(job)}%`, "text-white"] as const,
    done: [Check, ...outcome(job)] as const,
    skipped: [Minus, "Left as it was", "text-white/80"] as const,
    failed: [TriangleAlert, "Failed", "text-red-400"] as const,
  }[job.phase];
  return (
    <span
      className={cn(
        "inline-flex animate-fade-in items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-3xs font-semibold tabular-nums",
        tone,
        className,
      )}
    >
      <Icon
        aria-hidden
        className={cn("h-2.5 w-2.5 shrink-0", job.phase === "running" && "animate-spin")}
      />
      {text}
    </span>
  );
}

const progressOf = (job: FileJob, name: string) => ({
  role: "progressbar",
  "aria-label": `Progress of ${name}`,
  "aria-valuemin": 0,
  "aria-valuemax": 100,
  "aria-valuenow": percent(job),
});

/** Over the picture of a file in a job: dark while it waits, clearing from the left as it goes. */
export function FileJobVeil({ job, name }: { job: FileJob | undefined; name: string }) {
  if (!job || !isBusy(job)) return null;
  const running = job.phase === "running";
  return (
    <div
      {...(running && progressOf(job, name))}
      className="pointer-events-none absolute inset-0 animate-fade-in overflow-hidden text-white"
    >
      <div
        className={cn(
          "absolute inset-0 bg-black/75 transition-transform duration-300 ease-linear",
          running && "border-l-2 border-primary",
        )}
        style={{ transform: `translateX(${running ? percent(job) : 0}%)` }}
      />
      <div className="absolute inset-0 flex items-center justify-center text-shadow-lg">
        {running ? (
          <span className="text-2xl font-semibold tabular-nums">{percent(job)}%</span>
        ) : (
          <span className="text-xs font-medium text-white/80">Queued</span>
        )}
      </div>
    </div>
  );
}

/** Behind a list row of a file being worked on: fills it from the left. The row is `isolate`. */
export function FileJobFill({ job, name }: { job: FileJob | undefined; name: string }) {
  if (job?.phase !== "running") return null;
  return (
    <div
      {...progressOf(job, name)}
      className="pointer-events-none absolute inset-0 -z-10 animate-fade-in overflow-hidden"
    >
      <div
        className="absolute inset-0 border-r-2 border-primary bg-primary/20 transition-transform duration-300 ease-linear"
        style={{ transform: `translateX(${percent(job) - 100}%)` }}
      />
    </div>
  );
}

/** Under the name of a file being worked on, or of one a job is done with. */
export function FileJobFooter({
  job,
  ...result
}: {
  job: FileJob;
  codecNow?: string | null;
  onUndo?: (job: FileJob) => Promise<void>;
}) {
  if (job.phase === "running") {
    return <p className="text-3xs text-primary">{doingWord(job.type)}</p>;
  }
  return <FileJobResult job={job} {...result} />;
}

function resultText(job: FileJob, codecNow: string | null | undefined): string {
  const { before, after } = job;
  if (!after) return "Done";
  const made = MADE[job.type];
  if (made) return `${made}, ${formatSize(after.size)}`;
  const from = before.codec?.toUpperCase();
  const to = codecNow?.toUpperCase();
  return [
    from && to && from !== to ? `${from} to ${to}` : null,
    `${formatSize(before.size)} to ${formatSize(after.size)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What a finished job made of a file, with Undo where the original was kept. */
function FileJobResult({
  job,
  codecNow,
  onUndo,
  className,
}: {
  job: FileJob;
  codecNow?: string | null;
  onUndo?: (job: FileJob) => Promise<void>;
  className?: string;
}) {
  const [undoing, setUndoing] = useState(false);
  const text =
    job.phase === "done" ? resultText(job, codecNow) : (job.error ?? "Something went wrong");
  return (
    <div className={cn("flex min-w-0 animate-fade-in items-center gap-2 text-3xs", className)}>
      <TapHint content={text}>
        <span
          title={text}
          className={cn(
            "min-w-0 flex-1 truncate",
            job.phase === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {text}
        </span>
      </TapHint>
      {job.undoable && onUndo && (
        <button
          type="button"
          disabled={undoing}
          onClick={(e) => {
            e.stopPropagation();
            setUndoing(true);
            void onUndo(job).finally(() => setUndoing(false));
          }}
          className="touch-target flex shrink-0 items-center gap-1 font-medium text-primary hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {undoing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
          Undo
        </button>
      )}
    </div>
  );
}

/** A job's state at the end of a list row: in place of what the page says of a file at rest. */
export function FileJobCells({
  job,
  onUndo,
}: {
  job: FileJob;
  onUndo?: (job: FileJob) => Promise<void>;
}) {
  return (
    <span className="flex w-43 shrink-0 items-center justify-end gap-2 stacked:w-auto stacked:min-w-0">
      {isBusy(job) ? (
        <FileJobBadge job={job} />
      ) : (
        <FileJobResult job={job} onUndo={onUndo} className="w-full text-2xs" />
      )}
    </span>
  );
}
