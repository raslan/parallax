import { useState } from "react";
import {
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  RotateCcw,
  SkipForward,
  StopCircle,
  Terminal,
  X,
} from "lucide-react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import type { GalleryDownload } from "@/types/gallery";
import { DownloadStatusBadge } from "@/components/downloads-common/DownloadStatusBadge";
import { cn } from "@/lib/utils";
import { IconButton } from "@/components/IconButton";
import { TapHint } from "@/components/TapHint";

export function GalleryRow({
  row,
  onStop,
  onRemove,
  onRetry,
}: {
  row: GalleryDownload;
  onStop: (id: number) => void;
  onRemove: (id: number) => void;
  onRetry: (id: number) => void;
}) {
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [logExpanded, setLogExpanded] = useState(
    () => Boolean(row.log_tail) && row.files_failed > 0 && row.files_done === 0,
  );
  const [streamRef] = useAutoAnimate<HTMLDivElement>();

  const isActive = row.status === "pending" || row.status === "running";
  const isRunning = row.status === "running";
  const canRetry = row.status === "failed" || row.status === "cancelled";
  // Finished clean with nothing fetched: everything was already archived (the archive skips
  // silently, so "0 skipped" would read as if nothing happened).
  const upToDate =
    row.status === "completed" &&
    row.files_done === 0 &&
    row.files_skipped === 0 &&
    row.files_failed === 0;
  const isFileMode = row.url.startsWith("file:");
  const isHttp = !isFileMode && /^https?:\/\//i.test(row.url);
  const urlLabel = isFileMode ? "urls.txt (file mode)" : row.url;

  const act =
    "p-1 rounded hover:bg-muted/60 text-muted-foreground transition-colors pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:items-center pointer-coarse:justify-center";

  const urlLine = (
    <div className="flex items-center gap-2 min-w-0">
      <TapHint content={row.url}>
        <span
          className={cn(
            "min-w-0 wrap-anywhere @max-lg:line-clamp-2 @lg:truncate",
            isActive ? "text-sm font-medium" : "text-sm",
          )}
          title={row.url}
        >
          {urlLabel}
        </span>
      </TapHint>
      {isHttp && (
        <a
          href={row.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open source URL"
          className="touch-target opacity-0 group-hover:opacity-100 touch:opacity-100 transition-opacity text-muted-foreground hover:text-foreground shrink-0"
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );

  const errorBlock = row.error ? (
    <button
      onClick={() => setErrorExpanded((v) => !v)}
      className="text-left w-full wrap-anywhere pointer-coarse:min-h-11"
    >
      {errorExpanded ? (
        <pre className="text-2xs text-destructive whitespace-pre-wrap break-all font-mono leading-relaxed">
          {row.error}
        </pre>
      ) : (
        <p className="text-2xs text-destructive line-clamp-2">{row.error.split("\n")[0]}</p>
      )}
    </button>
  ) : null;

  const logBlock =
    row.log_tail && !upToDate ? (
      <div>
        <button
          onClick={() => setLogExpanded((v) => !v)}
          className="text-2xs text-muted-foreground/60 hover:text-muted-foreground inline-flex items-center gap-1 transition-colors pointer-coarse:min-h-11"
        >
          <ChevronRight
            className={cn("h-3 w-3 transition-transform", logExpanded && "rotate-90")}
          />
          <Terminal className="h-3 w-3" />
          output
        </button>
        {logExpanded && row.log_tail && (
          <pre className="mt-1 max-h-48 overflow-y-auto rounded bg-muted/40 p-2 text-2xs font-mono leading-relaxed text-muted-foreground whitespace-pre-wrap break-all">
            {row.log_tail}
          </pre>
        )}
      </div>
    ) : null;

  const actions = (
    <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 touch:opacity-100 transition-opacity">
      {isActive && (
        <IconButton
          label="Stop"
          onClick={() => onStop(row.id)}
          className={cn(act, "hover:text-red-400")}
        >
          <StopCircle className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {canRetry && (
        <IconButton
          label="Retry"
          onClick={() => onRetry(row.id)}
          className={cn(act, "hover:text-primary")}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {!isActive && (
        <IconButton
          label="Remove from list"
          onClick={() => onRemove(row.id)}
          className={cn(act, "hover:text-foreground")}
        >
          <X className="h-3.5 w-3.5" />
        </IconButton>
      )}
    </div>
  );

  // ---- Terminal row: compact history ---------------------------------------
  if (!isActive) {
    return (
      // The row answers to its own width: the queue is also narrow in a narrow desktop window.
      <div className="@container flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 border-l-2 border-transparent border-b border-border/40 last:border-b-0 hover:bg-muted/20 transition-colors group">
        <DownloadStatusBadge status={row.status} />

        {/* In a narrow row the details take their own line, under the badge and actions. */}
        <div className="flex-1 min-w-0 space-y-1 @max-lg:order-last @max-lg:basis-full">
          {urlLine}

          {upToDate ? (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Check className="h-3 w-3 shrink-0 text-emerald-400" />
              Up to date — nothing new to download
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums text-muted-foreground *:whitespace-nowrap">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Check className="h-3 w-3 shrink-0" />
                {row.files_done} downloaded
              </span>
              {row.files_skipped > 0 && (
                <span className="inline-flex items-center gap-1">
                  <SkipForward className="h-3 w-3 shrink-0" />
                  {row.files_skipped} skipped
                </span>
              )}
              {row.files_failed > 0 && (
                <span className="inline-flex items-center gap-1 text-destructive">
                  <X className="h-3 w-3 shrink-0" />
                  {row.files_failed} failed
                </span>
              )}
            </div>
          )}

          {row.last_filename && (
            <p className="text-3xs text-muted-foreground/40 font-mono truncate">
              last: {row.last_filename}
            </p>
          )}

          {errorBlock}

          {logBlock}
        </div>

        <div className="@max-lg:ml-auto">{actions}</div>
      </div>
    );
  }

  // ---- Active row: room + live motion ------------------------------------
  const recent = row.recent_files.slice(-3);

  return (
    <div className="@container border-l-2 border-primary/50 border-b border-border/40 last:border-b-0 px-4 py-4 hover:bg-muted/20 transition-colors group">
      <div className="flex flex-wrap items-start gap-4 @lg:flex-nowrap">
        {/* Left: badge + url + filename stream */}
        <div className="flex-1 min-w-0 space-y-2 @max-lg:basis-full">
          <div className="flex items-center gap-2">
            <DownloadStatusBadge status={row.status} />
            {isRunning && (
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse-ring shrink-0" />
            )}
          </div>

          {urlLine}

          <div ref={streamRef} className="space-y-1">
            <p className="flex items-center gap-1.5 text-sm font-mono text-muted-foreground min-w-0">
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{row.last_filename ?? "waiting for first file…"}</span>
            </p>
            {recent.map((f, i) => (
              <p
                key={`${f}-${i}`}
                className="pl-5 text-2xs font-mono text-muted-foreground/40 truncate"
              >
                {f}
              </p>
            ))}
          </div>
        </div>

        {/* Right: 3-up stat strip + hover actions */}
        <div className="flex items-start gap-4 shrink-0 @max-lg:basis-full">
          <div className="flex flex-col items-center min-w-14">
            <span
              key={row.files_done}
              className="inline-flex items-center gap-1 text-xl font-bold font-mono tabular-nums tracking-tight text-emerald-400 animate-pop"
            >
              <Check className="h-4 w-4 shrink-0" />
              {row.files_done}
            </span>
            <span className="text-3xs uppercase tracking-widest text-muted-foreground/60">
              done
            </span>
          </div>

          {row.files_skipped > 0 && (
            <div className="flex flex-col items-center min-w-14">
              <span
                key={row.files_skipped}
                className="inline-flex items-center gap-1 text-xl font-bold font-mono tabular-nums tracking-tight text-muted-foreground animate-pop"
              >
                <SkipForward className="h-4 w-4 shrink-0" />
                {row.files_skipped}
              </span>
              <span className="text-3xs uppercase tracking-widest text-muted-foreground/60">
                skipped
              </span>
            </div>
          )}

          {row.files_failed > 0 && (
            <div className="flex flex-col items-center min-w-14">
              <span
                key={row.files_failed}
                className="inline-flex items-center gap-1 text-xl font-bold font-mono tabular-nums tracking-tight text-destructive animate-pop"
              >
                <X className="h-4 w-4 shrink-0" />
                {row.files_failed}
              </span>
              <span className="text-3xs uppercase tracking-widest text-muted-foreground/60">
                failed
              </span>
            </div>
          )}

          <div className="@max-lg:ml-auto">{actions}</div>
        </div>
      </div>

      {errorBlock && <div className="mt-3">{errorBlock}</div>}

      {logBlock && <div className="mt-3">{logBlock}</div>}
    </div>
  );
}
