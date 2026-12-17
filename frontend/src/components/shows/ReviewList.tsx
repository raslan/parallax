import { useAutoAnimate } from "@formkit/auto-animate/react";
import { Check, CheckCheck, Film, Trash2 } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { EMPTY_VALUE, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ShowEpisode } from "@/types/shows";

export type ReviewEdit = { season?: string; episode?: string };

function Thumb({ video, className }: { video: ShowEpisode; className?: string }) {
  return (
    <div
      className={cn(
        "relative aspect-video shrink-0 overflow-hidden rounded bg-muted text-muted-foreground",
        className,
      )}
    >
      {video.thumbnail_url ? (
        <img
          src={video.thumbnail_url}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-full w-full object-cover"
          onError={(ev) => {
            (ev.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <Film className="absolute inset-0 m-auto h-6 w-6" aria-hidden />
      )}
      <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-2xs text-white tabular-nums">
        {video.duration == null ? EMPTY_VALUE : formatDuration(video.duration)}
      </span>
    </div>
  );
}

function NumberField({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-2xs font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full tabular-nums sm:w-20"
      />
    </label>
  );
}

/** The search box and the line saying how many held videos it leaves. */
export function ReviewSearch({
  query,
  onQuery,
  shown,
  total,
}: {
  query: string;
  onQuery: (q: string) => void;
  shown: number;
  total: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToolbarSearch
        value={query}
        onChange={onQuery}
        placeholder="Search held videos…"
        className="w-full sm:w-72"
      />
      {query.trim() && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {shown} of {total} shown
        </span>
      )}
    </div>
  );
}

/** "Approve all (N)", or "Approve shown (N)" while a search is active. */
export function ReviewBulkButton({
  filtered,
  count,
  disabled,
  onClick,
}: {
  filtered: boolean;
  count: number;
  disabled: boolean;
  onClick: () => void;
}) {
  const desktop = useIsDesktop();
  return (
    <Button
      onClick={onClick}
      disabled={disabled}
      className={cn("pointer-coarse:h-11", !desktop && "w-full")}
    >
      <CheckCheck className="mr-2 h-4 w-4" />
      {filtered ? `Approve shown (${count})` : `Approve all (${count})`}
    </Button>
  );
}

/** One card per held video: set its season and episode, then approve or reject it. */
export function ReviewList({
  videos,
  sourceTitles,
  edits,
  onEdit,
  onApprove,
  onReject,
  busy,
}: {
  videos: ShowEpisode[];
  sourceTitles: ReadonlyMap<number, string>;
  edits: Readonly<Record<number, ReviewEdit>>;
  onEdit: (id: number, field: keyof ReviewEdit, value: string) => void;
  onApprove: (video: ShowEpisode) => void;
  onReject: (video: ShowEpisode) => void;
  busy: boolean;
}) {
  const desktop = useIsDesktop();
  const [listRef] = useAutoAnimate<HTMLUListElement>();
  return (
    <ul ref={listRef} className="space-y-3">
      {videos.map((v) => {
        const title = v.title || "Untitled";
        const source = v.source_id == null ? undefined : sourceTitles.get(v.source_id);
        const year = v.upload_date?.slice(0, 4);
        const meta = [source, year ? `uploaded ${year}` : null].filter(Boolean).join(" · ");
        return (
          <li
            key={v.id}
            data-layout={desktop ? "desktop" : "phone"}
            className={cn(
              "min-w-0 rounded-md border border-border bg-px-surface p-3",
              desktop ? "flex gap-4" : "space-y-3",
            )}
          >
            <Thumb video={v} className={desktop ? "w-44 shrink-0" : "w-full"} />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="min-w-0">
                <p className="text-sm font-medium wrap-anywhere">{title}</p>
                {meta && (
                  <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">{meta}</p>
                )}
              </div>
              <div className={cn("flex gap-3", desktop ? "flex-wrap items-end" : "flex-col")}>
                <div className="flex gap-3">
                  <NumberField
                    label="Season"
                    name={`Season for ${title}`}
                    value={edits[v.id]?.season ?? String(v.season ?? "")}
                    onChange={(value) => onEdit(v.id, "season", value)}
                  />
                  <NumberField
                    label="Episode"
                    name={`Episode for ${title}`}
                    value={edits[v.id]?.episode ?? String(v.episode ?? "")}
                    onChange={(value) => onEdit(v.id, "episode", value)}
                  />
                </div>
                <div className={cn("flex flex-wrap gap-2", desktop ? "ml-auto" : "w-full")}>
                  <Button
                    variant="outline"
                    aria-label={`Reject ${title}`}
                    disabled={busy}
                    onClick={() => onReject(v)}
                    className={cn(
                      "text-destructive hover:text-destructive pointer-coarse:h-11",
                      !desktop && "flex-1",
                    )}
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" />
                    Reject
                  </Button>
                  <Button
                    aria-label={`Approve ${title}`}
                    disabled={busy}
                    onClick={() => onApprove(v)}
                    className={cn("pointer-coarse:h-11", !desktop && "flex-1")}
                  >
                    <Check className="mr-1.5 h-4 w-4" />
                    Approve
                  </Button>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
