import { FolderCog, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatRelative, parseServerDate } from "@/lib/format";
import type { ObsRootState } from "@/types/observatory";

/**
 * How the folder scan is doing, as a quiet line plus a Rescan button. The warnings only add to
 * the page: the library below keeps showing what the last scan found.
 */
export function ScanStatus({
  state,
  scanning,
  progress,
  rescanPending,
  onRescan,
  onChooseFolder,
}: {
  state: Pick<ObsRootState, "lastScanAt" | "lastScanStatus">;
  scanning: boolean;
  /** 0-100, or null when the scan runs without a number. */
  progress: number | null;
  rescanPending: boolean;
  onRescan: () => void;
  onChooseFolder: () => void;
}) {
  const { lastScanAt, lastScanStatus } = state;
  const busy = scanning || rescanPending;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        {scanning ? (
          <span role="status" className="flex min-w-0 flex-1 items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" />
            <span className="shrink-0">
              {progress === null
                ? "Scanning your folder..."
                : `Scanning your folder... ${progress}%`}
            </span>
            {progress !== null && (
              <span
                role="progressbar"
                aria-label="Scan progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="h-1 max-w-40 flex-1 overflow-hidden rounded-full bg-muted"
              >
                <span
                  className="block h-full origin-left bg-primary"
                  style={{ transform: `scaleX(${progress / 100})` }}
                />
              </span>
            )}
          </span>
        ) : lastScanStatus === "ok" && lastScanAt ? (
          <span>Updated {formatRelative(parseServerDate(lastScanAt))}</span>
        ) : (
          <span />
        )}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs"
            onClick={onChooseFolder}
            disabled={scanning}
          >
            <FolderCog className="h-3.5 w-3.5" />
            Change folder
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs"
            onClick={onRescan}
            disabled={busy}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Rescan
          </Button>
        </div>
      </div>
      {lastScanStatus === "unavailable" && !scanning && (
        <Alert>
          <TriangleAlert className="h-4 w-4" />
          <div>
            Observatory can't reach your folder right now. Showing what it knew from the last scan
            {lastScanAt ? ` (last updated ${formatRelative(parseServerDate(lastScanAt))})` : ""}.
          </div>
        </Alert>
      )}
      {lastScanStatus === "root_changed" && !scanning && (
        <Alert>
          <TriangleAlert className="h-4 w-4" />
          <div className="flex items-center justify-between gap-3">
            <span>The folder changed. Choose it again to rescan.</span>
            <Button size="sm" variant="outline" className="shrink-0" onClick={onChooseFolder}>
              Choose folder
            </Button>
          </div>
        </Alert>
      )}
    </div>
  );
}
