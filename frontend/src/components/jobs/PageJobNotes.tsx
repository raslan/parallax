import { X } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { RetryCpuButton } from "@/components/jobs/RetryCpuButton";
import type { usePageJobs } from "@/hooks/usePageJobs";
import { jobHasFileErrors } from "@/lib/jobFilesStore";
import { canRetryCpu } from "@/lib/retryCpu";

function Note({
  text,
  onDismiss,
  children,
}: {
  text: string;
  onDismiss: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 animate-slide-up-fade items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
      <div className="min-w-0 flex-1 space-y-2">
        <p role="alert" className="text-xs text-red-400 wrap-anywhere">
          {text}
        </p>
        {children}
      </div>
      <IconButton
        label="Dismiss"
        onClick={onDismiss}
        className="touch-target self-start rounded p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

/**
 * What went wrong with a page's jobs and is not said on a file: a job that would not start, one
 * that failed as a whole, and one whose files can be tried again without the GPU.
 */
export function PageJobNotes({
  jobs,
  retryText,
}: {
  jobs: ReturnType<typeof usePageJobs>;
  /** Beside Retry with CPU. */
  retryText?: string;
}) {
  return (
    <>
      {jobs.startError && <Note text={jobs.startError} onDismiss={jobs.dismissStartError} />}
      {jobs.failed
        .filter((j) => canRetryCpu(j) || !jobHasFileErrors(j.id))
        .map((j) => (
          <Note key={j.id} text={j.error ?? ""} onDismiss={() => jobs.dismiss(j.id)}>
            {canRetryCpu(j) && (
              <RetryCpuButton
                jobId={j.id}
                onRetried={() => jobs.onRetried(j.id)}
                helperText={retryText}
              />
            )}
          </Note>
        ))}
    </>
  );
}
