import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RetryCpuButton } from "@/components/jobs/RetryCpuButton";
import { ProgressBar } from "@/components/ProgressBar";
import { cn } from "@/lib/utils";

const COMPRESS_LABELS = {
  done: "Compression complete",
  failed: "Compression failed",
  running: (file: string) => `Compressing: ${file}`,
};

/**
 * Compress job progress / result banner. The page owns the `jobId != null`
 * mount guard; this just renders the box given the poll state.
 */
export function CompressProgress({
  isRunning,
  isDone,
  jobStatus,
  jobProgress,
  jobCurrentFile,
  jobError,
  startError,
  onCancel,
  labels = COMPRESS_LABELS,
  jobId = null,
  canRetry = false,
  onRetried,
}: {
  isRunning: boolean;
  isDone: boolean;
  jobStatus: string | null;
  jobProgress: number;
  jobCurrentFile: string | null;
  jobError: string | null;
  startError: string | null;
  onCancel: () => void;
  /** Wording override for non-compress jobs (Splice) — defaults to compression copy. */
  labels?: typeof COMPRESS_LABELS;
  /** Offer **Retry with CPU** for this job when `canRetry`. */
  jobId?: number | null;
  canRetry?: boolean;
  onRetried?: (newJobId: number) => void;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border px-4 py-3 space-y-2 max-w-2xl",
        isDone && jobStatus === "completed"
          ? "border-green-500/30 bg-green-500/5"
          : isDone
            ? "border-red-500/30 bg-red-500/5"
            : "border-primary/30 bg-primary/5",
      )}
    >
      <div className="flex items-center gap-3">
        {isRunning && <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />}
        <span role="status" className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">
          {jobStatus === "completed"
            ? labels.done
            : jobStatus === "cancelled"
              ? "Cancelled"
              : jobStatus === "failed"
                ? labels.failed
                : jobCurrentFile
                  ? labels.running(jobCurrentFile)
                  : "Starting…"}
        </span>
        {isRunning && (
          <Button
            size="sm"
            variant="ghost"
            onClick={onCancel}
            className="touch-target h-7 px-2 text-muted-foreground"
          >
            <X className="h-3.5 w-3.5 mr-1" /> Cancel
          </Button>
        )}
      </div>
      <ProgressBar value={jobProgress} label="Job progress" />
      {(jobError || startError) && (
        <p className="text-xs text-red-400 wrap-anywhere">{jobError || startError}</p>
      )}
      {isDone && canRetry && jobId != null && onRetried && (
        <RetryCpuButton jobId={jobId} onRetried={onRetried} />
      )}
    </div>
  );
}
