import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ProgressBar";
import type { SyncSnapshot } from "@/types/shows";

const PHASES = { listing: "Looking for new videos", filing: "Filing episodes" } as const;

/** The strip above the episodes while a sync runs, or the reason the last one stopped. */
export function SyncProgress({
  snapshot,
  onCancel,
}: {
  snapshot: SyncSnapshot | null;
  onCancel: () => void;
}) {
  if (!snapshot) return null;
  if (!snapshot.active) {
    return snapshot.error ? (
      <Card role="alert" className="border-destructive/50 bg-px-surface p-3 text-sm">
        {snapshot.error}
      </Card>
    ) : null;
  }
  const current = snapshot.videos[0];
  const running = snapshot.videos;
  const pct = snapshot.total
    ? ((snapshot.done + running.reduce((sum, v) => sum + v.progress, 0) / 100) / snapshot.total) *
      100
    : null;
  const title =
    snapshot.phase === "downloading"
      ? `Downloading ${Math.min(snapshot.done + running.length, snapshot.total)} of ${snapshot.total}`
      : (PHASES[snapshot.phase as keyof typeof PHASES] ?? "Syncing");
  return (
    <Card className="animate-fade-in space-y-2 bg-px-surface p-3" aria-live="polite">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-medium tabular-nums">{title}</span>
        {current?.speed && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {current.speed}
          </span>
        )}
      </div>
      <ProgressBar value={snapshot.phase === "downloading" ? pct : null} label="Sync progress" />
      <ul className="space-y-1">
        {snapshot.videos.slice(0, 3).map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate text-muted-foreground">{v.title}</span>
            <span className="shrink-0 tabular-nums">{Math.round(v.progress)}%</span>
          </li>
        ))}
      </ul>
      {snapshot.waiting > 0 && (
        <p className="text-xs text-muted-foreground">Waiting before the next video</p>
      )}
      {snapshot.queued > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">{snapshot.queued} queued</p>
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
