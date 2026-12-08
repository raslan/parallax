import { useState } from "react";
import { Cpu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";

/**
 * The **Retry with CPU** action shown beside a job that failed on the GPU encoder. It re-runs
 * only the files that failed, on the software encoder, and hands the new job's id back so the
 * page can follow it with `useJobPoll`.
 */
export function RetryCpuButton({
  jobId,
  onRetried,
  disabled,
  helperText,
}: {
  jobId: number;
  onRetried: (newJobId: number) => void;
  disabled?: boolean;
  helperText?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    setBusy(true);
    setError(null);
    try {
      const { job_id } = await api.retryCpu(jobId);
      onRetried(job_id);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <Button
        size="sm"
        variant="outline"
        onClick={handleClick}
        disabled={busy || disabled}
        className="h-7 px-2 pointer-coarse:h-11"
      >
        <Cpu className="h-3.5 w-3.5 mr-1.5" />
        Retry with CPU
      </Button>
      {helperText && !error && <span className="text-xs text-muted-foreground">{helperText}</span>}
      {error && <span className="min-w-0 text-xs text-red-400 wrap-anywhere">{error}</span>}
    </div>
  );
}
