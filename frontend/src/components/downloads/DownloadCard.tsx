import { useState } from "react";
import { ExternalLink, ImageOff, Play, RotateCcw, StopCircle, Trash2, X } from "lucide-react";
import type { DownloadItem } from "@/types/download";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./StatusBadge";
import { ProgressBar } from "@/components/ProgressBar";
import { IconButton } from "@/components/IconButton";
import { Tip } from "@/components/Tip";
import { TapHint } from "@/components/TapHint";

export function DownloadCard({
  item,
  onPlay,
  onClear,
  onDeleteFile,
  onRetry,
}: {
  item: DownloadItem;
  onPlay: (item: DownloadItem) => void;
  onClear: (id: number) => void;
  onDeleteFile: (id: number) => void;
  onRetry: (id: number) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isActive = item.status === "pending" || item.status === "running";
  const isCompleted = item.status === "completed";
  const canPlay = isCompleted && !!item.output_path;

  const handleDeleteFile = (e: React.MouseEvent) => {
    if (e.shiftKey) {
      onDeleteFile(item.id);
    } else {
      setConfirmDelete(true);
    }
  };

  const act =
    "p-1 rounded hover:bg-muted/60 text-muted-foreground transition-colors pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:items-center pointer-coarse:justify-center";

  return (
    // The row answers to its own width: the queue is also narrow in a narrow desktop window.
    <div className="@container flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 border-b border-border/40 last:border-0 hover:bg-muted/20 transition-colors group">
      {/* Thumbnail */}
      <div className="w-24 h-[54px] shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center relative">
        {item.thumbnail_url && !imgError ? (
          <img
            src={`/api/downloads/${item.id}/thumbnail`}
            alt=""
            className="w-full h-full object-cover"
            onError={() => setImgError(true)}
            loading="lazy"
          />
        ) : (
          <ImageOff className="h-5 w-5 text-muted-foreground/30" />
        )}
        {canPlay && (
          <button
            onClick={() => onPlay(item)}
            aria-label="Play preview"
            // Touch has no hover: the glyph stays, over a lighter veil so the picture shows.
            className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity touch:bg-black/30 touch:opacity-100"
          >
            <Play className="h-5 w-5 text-white" />
          </button>
        )}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0 space-y-1 min-h-0">
        <TapHint content={item.title ?? item.url}>
          <p
            className="text-sm font-medium leading-tight wrap-anywhere @max-lg:line-clamp-2 @lg:truncate"
            title={item.title ?? item.url}
          >
            {item.title ?? (
              <span className="font-mono text-muted-foreground text-xs break-all line-clamp-1">
                {item.url}
              </span>
            )}
          </p>
        </TapHint>
        <div className="flex items-center gap-2">
          {item.uploader && (
            <span className="text-xs text-muted-foreground/60 truncate">{item.uploader}</span>
          )}
          {item.duration != null && (
            <span className="text-xs text-muted-foreground/40 shrink-0">
              {formatDuration(item.duration)}
            </span>
          )}
        </div>

        {/* Progress bar */}
        {isActive && (
          <div className="space-y-0.5">
            <ProgressBar
              value={item.progress > 0 ? item.progress : item.status === "running" ? null : 0}
              label="Download progress"
              className="h-1"
            />
            <div className="flex items-center justify-between">
              <span className="text-3xs text-muted-foreground/50 tabular-nums">
                {item.progress > 0
                  ? `${Math.round(item.progress)}%`
                  : item.status === "running"
                    ? "Processing…"
                    : "Waiting…"}
              </span>
              {(item.speed || item.eta) && (
                <span className="text-3xs text-muted-foreground/50 font-mono">
                  {item.speed}
                  {item.speed && item.eta ? " · " : ""}
                  {item.eta ? `ETA ${item.eta}` : ""}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Error */}
        {item.error && (
          <button onClick={() => setErrorExpanded((v) => !v)} className="text-left w-full">
            {errorExpanded ? (
              <pre className="text-2xs text-red-400 whitespace-pre-wrap break-all font-mono leading-relaxed">
                {item.error}
              </pre>
            ) : (
              <p className="text-2xs text-red-400 line-clamp-2">{item.error.split("\n")[0]}</p>
            )}
          </button>
        )}

        {/* Output path */}
        {isCompleted && item.output_path && (
          <TapHint content={item.output_path}>
            <p
              className="text-3xs text-muted-foreground/40 font-mono truncate"
              title={item.output_path}
            >
              {item.output_path}
            </p>
          </TapHint>
        )}
      </div>

      {/* Badge and actions: their own columns, or a line under the rest in a narrow row. */}
      <div className="flex shrink-0 items-center gap-3 @max-lg:basis-full @max-lg:justify-between">
        <StatusBadge status={item.status} />

        {confirmDelete ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-muted-foreground/70">Delete file?</span>
            <button
              onClick={() => {
                setConfirmDelete(false);
                onDeleteFile(item.id);
              }}
              className="px-2 py-0.5 text-xs rounded bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30 transition-colors pointer-coarse:min-h-11 pointer-coarse:px-4"
            >
              Yes
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="px-2 py-0.5 text-xs rounded hover:bg-muted/60 text-muted-foreground border border-border/50 transition-colors pointer-coarse:min-h-11 pointer-coarse:px-4"
            >
              No
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 touch:opacity-100 transition-opacity">
            <Tip label="Open source URL">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open source URL"
                className={cn(act, "hover:text-foreground")}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Tip>
            {canPlay && (
              <IconButton
                label="Play"
                onClick={() => onPlay(item)}
                className={cn(act, "hover:text-foreground")}
              >
                <Play className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {isActive && (
              <IconButton
                label="Stop download"
                onClick={() => onClear(item.id)}
                className={cn(act, "hover:text-red-400")}
              >
                <StopCircle className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {!isActive && (
              <IconButton
                label="Remove from list"
                onClick={() => onClear(item.id)}
                className={cn(act, "hover:text-foreground")}
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {(item.status === "failed" || item.status === "cancelled") && (
              <IconButton
                label="Retry download"
                onClick={() => onRetry(item.id)}
                className={cn(act, "hover:text-primary")}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {isCompleted && (
              <IconButton
                label="Delete file from disk (Shift+click to skip confirm)"
                onClick={handleDeleteFile}
                className={cn(act, "hover:text-red-400")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
