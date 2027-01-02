import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ProgressBar";
import { SyncErrors } from "@/components/shows/SyncErrors";
import { SyncSummary } from "@/components/shows/SyncSummary";
import { SyncVideoList } from "@/components/shows/SyncVideoList";
import type { SyncSnapshot } from "@/types/shows";

const PHASES = { listing: "Looking for new videos", filing: "Filing episodes" } as const;

/** The strip above the episodes: the videos of a running sync, or what the last one did. */
export function SyncProgress({
  snapshot,
  retryDisabled,
  onCancel,
  onRetry,
}: {
  snapshot: SyncSnapshot | null;
  retryDisabled: boolean;
  onCancel: () => void;
  onRetry: () => void;
}) {
  if (!snapshot) return null;
  if (!snapshot.active) {
    if (snapshot.summary) {
      return (
        <SyncSummary summary={snapshot.summary} retryDisabled={retryDisabled} onRetry={onRetry} />
      );
    }
    return snapshot.errors.length > 0 ? (
      <Card className="border-destructive/50 bg-px-surface p-3">
        <SyncErrors errors={snapshot.errors} />
      </Card>
    ) : null;
  }
  const running = snapshot.videos;
  const current = running[0];
  const queue = snapshot.queue ?? [];
  const pct = snapshot.total
    ? ((snapshot.done + running.reduce((sum, v) => sum + v.progress, 0) / 100) / snapshot.total) *
      100
    : null;
  const title =
    snapshot.phase === "downloading"
      ? `Downloading ${Math.min(snapshot.done + running.length, snapshot.total)} of ${snapshot.total}`
      : (PHASES[snapshot.phase as keyof typeof PHASES] ?? "Syncing");
  return (
    <Card className="animate-fade-in space-y-2 bg-px-surface p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span aria-live="polite" className="min-w-0 truncate font-medium tabular-nums">
          {title}
        </span>
        {current?.speed && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {current.speed}
          </span>
        )}
      </div>
      <ProgressBar value={snapshot.phase === "downloading" ? pct : null} label="Sync progress" />
      {snapshot.limited_by && (
        <p role="status" className="text-sm text-amber-500">
          {snapshot.limited_by} is limiting this connection, so no more videos are started.
        </p>
      )}
      <SyncErrors errors={snapshot.errors} />
      <SyncVideoList
        label="Downloading"
        startOpen
        rows={running.map((v) => ({ ...v, detail: `${Math.round(v.progress)}%` }))}
      />
      <SyncVideoList
        label="Failed"
        startOpen
        rows={queue.filter((v) => v.state === "failed" || v.state === "unavailable")}
      />
      <SyncVideoList label="Waiting" rows={queue.filter((v) => v.state === "waiting")} />
      <SyncVideoList
        label="Downloaded"
        rows={queue.filter((v) => v.state === "downloaded")}
        note="They are added to the show together when every download is done."
      />
      <SyncVideoList
        label="Added"
        rows={queue.filter((v) => v.state === "filed" || v.state === "held")}
      />
      {snapshot.waiting > 0 && (
        <p className="text-xs text-muted-foreground">Waiting before the next video</p>
      )}
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 pointer-coarse:h-11"
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </Card>
  );
}
