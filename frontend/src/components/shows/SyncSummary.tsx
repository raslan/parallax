import { RefreshCw } from "lucide-react";
import { RelativeTime } from "@/components/RelativeTime";
import { RateLimitNotice } from "@/components/shows/RateLimitNotice";
import { SyncErrors } from "@/components/shows/SyncErrors";
import { SyncVideoList } from "@/components/shows/SyncVideoList";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { SyncSummary as Summary } from "@/types/shows";

function counts(s: Summary): string {
  const parts = [
    s.added > 0 && `${s.added} added`,
    s.held > 0 && `${s.held} held for review`,
    s.failed.length > 0 && `${s.failed.length} failed`,
    s.unavailable.length > 0 && `${s.unavailable.length} unavailable`,
    s.waiting > 0 && `${s.waiting} waiting`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Nothing new";
}

/** What the last sync did. It stays until the next one. */
export function SyncSummary({
  summary,
  retryDisabled,
  onRetry,
}: {
  summary: Summary;
  retryDisabled: boolean;
  onRetry: () => void;
}) {
  return (
    <Card aria-label="Last sync" role="region" className="space-y-2 bg-px-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <p className="min-w-0 font-medium tabular-nums">
          {summary.stopped || summary.limited_by ? "Last sync, stopped early" : "Last sync"}:{" "}
          {counts(summary)}
        </p>
        <RelativeTime iso={summary.finished_at} className="text-xs text-muted-foreground" />
      </div>
      {summary.limited_by && (
        <RateLimitNotice site={summary.limited_by} waiting={summary.waiting} />
      )}
      <SyncErrors errors={summary.errors} />
      <SyncVideoList label="Failed" rows={summary.failed} startOpen />
      <SyncVideoList
        label="Unavailable"
        rows={summary.unavailable}
        note="These cannot be downloaded any more, so they are not tried again."
      />
      {(summary.failed.length > 0 || summary.waiting > 0) && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <p className="mr-auto text-xs text-muted-foreground">
            {summary.waiting > 0
              ? "Resume starts a sync, which goes on with the rest."
              : "Retry starts a sync, which tries these again."}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={retryDisabled}
            onClick={onRetry}
            className="pointer-coarse:h-11"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            {summary.waiting > 0 ? "Resume" : "Retry failed videos"}
          </Button>
        </div>
      )}
    </Card>
  );
}
