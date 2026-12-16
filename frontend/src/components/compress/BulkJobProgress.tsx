import type { ComponentProps } from "react";
import { CompressProgress } from "@/components/compress/CompressProgress";
import type { useBulkJob } from "@/hooks/useBulkJob";

/** The progress banner of a page's `useBulkJob`; nothing until there is a job or a failed start. */
export function BulkJobProgress({
  job,
  ...rest
}: {
  job: ReturnType<typeof useBulkJob>;
} & Partial<
  Pick<
    ComponentProps<typeof CompressProgress>,
    "labels" | "jobId" | "canRetry" | "onRetried" | "startError"
  >
>) {
  const startError = rest.startError ?? job.startError;
  const hasJob = job.jobId != null && (job.isRunning || job.isDone);
  if (!hasJob && !startError) return null;
  // A start that failed with nothing running takes the banner over from any earlier result.
  const failedStart = startError != null && !job.isRunning;
  return (
    <CompressProgress
      {...rest}
      isRunning={job.isRunning}
      isDone={failedStart || job.isDone}
      jobStatus={failedStart ? "failed" : job.status}
      jobProgress={failedStart ? 0 : job.progress}
      jobCurrentFile={job.currentFile}
      jobError={failedStart ? null : job.error}
      startError={startError}
      canRetry={!failedStart && rest.canRetry}
      onCancel={() => void job.cancel()}
    />
  );
}
