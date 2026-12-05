import { RefreshCw } from "lucide-react";
import { OB_HEADER_CONTROL, OB_HEIGHT } from "@/lib/observatoryControls";
import { cn } from "@/lib/utils";

/**
 * The header's Rescan of the current library. While its scan runs the button waits, its icon turns
 * and it shows the percentage when one is known. The word shows only on wide screens.
 */
export function RescanButton({
  scanning,
  progress,
  pending,
  onRescan,
}: {
  scanning: boolean;
  /** 0-100, or null when the scan runs without a number. */
  progress: number | null;
  /** The request to start a scan is in flight. */
  pending: boolean;
  onRescan: () => void;
}) {
  const status = scanning ? "Scanning your folder" : "";
  return (
    <>
      <button
        type="button"
        onClick={onRescan}
        disabled={scanning || pending}
        aria-label={!scanning ? "Rescan" : progress === null ? status : `${status}: ${progress}%`}
        className={cn(
          OB_HEIGHT,
          OB_HEADER_CONTROL,
          "inline-flex min-w-9 shrink-0 justify-center gap-1.5 px-2.5 text-xs tabular-nums text-muted-foreground hover:text-foreground disabled:pointer-events-none pointer-coarse:min-w-11",
        )}
      >
        <RefreshCw
          className={cn("size-4 shrink-0", scanning && "motion-safe:animate-spin")}
          aria-hidden
        />
        {!scanning ? (
          <span className="hidden lg:inline">Rescan</span>
        ) : (
          progress !== null && <span>{progress}%</span>
        )}
      </button>
      {scanning && (
        <span role="status" className="sr-only">
          {status}
        </span>
      )}
    </>
  );
}
