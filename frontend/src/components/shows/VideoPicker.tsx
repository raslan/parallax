import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ShowVideo } from "@/types/shows";

/** A searchable list of a channel's videos; picking one calls `onPick` with its id. */
export function VideoPicker({
  videos,
  loading,
  error,
  value,
  onPick,
}: {
  videos: ShowVideo[] | null;
  loading: boolean;
  error: string | null;
  value: string | null;
  onPick: (video: ShowVideo) => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const shown = (videos ?? []).filter(
    (v) => !needle || `${v.title ?? ""} ${v.uploader ?? ""}`.toLowerCase().includes(needle),
  );

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the videos…
      </p>
    );
  }
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!videos) return null;

  return (
    <div className="space-y-2 rounded-md border border-border bg-background p-2">
      <ToolbarSearch
        value={search}
        onChange={setSearch}
        placeholder="Search videos…"
        className="w-full"
      />
      <p className="text-xs tabular-nums text-muted-foreground">
        {shown.length} of {videos.length} shown
      </p>
      <ul className="max-h-48 space-y-0.5 overflow-y-auto">
        {shown.map((v) => (
          <li key={v.video_id}>
            <button
              type="button"
              aria-pressed={v.video_id === value}
              onClick={() => onPick(v)}
              className={cn(
                "flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left text-sm pointer-coarse:min-h-11",
                v.video_id === value ? "bg-primary/15 text-primary" : "hover:bg-accent",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{v.title ?? v.video_id}</span>
              {v.duration != null && (
                <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                  {formatDuration(v.duration)}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
