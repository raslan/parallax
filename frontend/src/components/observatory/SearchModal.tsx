import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { Folder, Pause, Play, Search, X } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { EntryTile } from "@/components/observatory/EntryTile";
import { JustifiedRows } from "@/components/observatory/JustifiedRows";
import { PillSwitch } from "@/components/observatory/PillSwitch";
import { ViewerModal } from "@/components/observatory/ViewerModal";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { entryAspect, tintFor } from "@/lib/observatoryMedia";
import { formatDuration } from "@/lib/format";
import { folderHref } from "@/lib/observatoryRoutes";
import { cn } from "@/lib/utils";
import type { ObsEntry, ObsKind, ObsSearchResult } from "@/types/observatory";

const GROUP_CAP = 60;

type Filter = "all" | ObsKind;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "video", label: "Videos" },
  { id: "image", label: "Photos" },
  { id: "audio", label: "Audio" },
];

const parentOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));

/** The folder an item sits in, as links to each level. */
function PathLinks({
  relPath,
  rootId,
  audio,
  onNavigate,
  className,
}: {
  relPath: string;
  rootId: number;
  audio: boolean;
  onNavigate: () => void;
  className?: string;
}) {
  const parts = parentOf(relPath).split("/").filter(Boolean);
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-x-1 text-xs", className)}>
      {parts.length === 0 && <span>Library</span>}
      {parts.map((part, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1">
          {i > 0 && <span aria-hidden>/</span>}
          <Link
            to={folderHref(parts.slice(0, i + 1).join("/"), rootId, audio)}
            onClick={onNavigate}
            className="truncate rounded-sm underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {part}
          </Link>
        </span>
      ))}
    </span>
  );
}

function GoToFile({
  entry,
  onGo,
  className,
}: {
  entry: ObsEntry;
  onGo: (e: ObsEntry) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Go to file ${entry.name}`}
      onClick={() => onGo(entry)}
      className={cn(
        "shrink-0 whitespace-nowrap rounded-sm text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      Go to file
    </button>
  );
}

function ShowAll({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        OB_CONTROL,
        "rounded-(--ob-radius-pill) border border-border text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      Show all {count}
    </button>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The Observatory search modal: a query box over results shown as a gallery (videos, photos,
 * audio). Photos and videos open in the viewer over the results; audio plays through the shared
 * player; "Go to file" and the path links leave for the folder. Escape closes and focus goes
 * back to the opener. Nothing here changes a file.
 */
export function SearchModal({
  query,
  rootId,
  onQueryChange,
  pending,
  error,
  onRetry,
  result,
  playingPath,
  playing,
  onPlayAudio,
  onGoToFile,
  onClose,
}: {
  query: string;
  /** The library being searched: its files, links and previews. */
  rootId: number;
  onQueryChange: (q: string) => void;
  /** Typing has not settled or the request is in flight. */
  pending: boolean;
  error: unknown;
  onRetry: () => void;
  /** Null until a settled, non-empty query has answered. */
  result: ObsSearchResult | null;
  /** The audio file the player has loaded, and whether it is playing. */
  playingPath: string | null;
  playing: boolean;
  onPlayAudio: (entry: ObsEntry, queue: ObsEntry[]) => void;
  onGoToFile: (entry: ObsEntry) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [openPath, setOpenPath] = useState<string | null>(null);
  // Videos and audio are plain lists, so they stop at a cap until the visitor asks for all.
  const [expanded, setExpanded] = useState({ video: false, audio: false });

  const videos = useMemo(
    () => (filter === "all" || filter === "video" ? (result?.video ?? []) : []),
    [result, filter],
  );
  const photos = useMemo(
    () => (filter === "all" || filter === "image" ? (result?.image ?? []) : []),
    [result, filter],
  );
  const audio = useMemo(
    () => (filter === "all" || filter === "audio" ? (result?.audio ?? []) : []),
    [result, filter],
  );
  const folders = filter === "all" ? (result?.folders ?? []) : [];
  const viewable = useMemo(
    () => [...videos, ...photos].filter((e) => !e.missing),
    [videos, photos],
  );
  const viewerIndex = openPath === null ? -1 : viewable.findIndex((e) => e.relPath === openPath);
  const viewerOpen = viewerIndex !== -1;
  const photoRows = useMemo(
    () => photos.map((entry) => ({ id: entry.relPath, aspect: entryAspect(entry), entry })),
    [photos],
  );

  // Capture the opener before the dialog takes focus; give it back on close. Opened by `/`
  // nothing useful has focus, so the visible trigger takes it.
  useLayoutEffect(() => {
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    input.current?.focus({ preventScroll: true });
    return () => {
      const back =
        (opener?.isConnected ? opener : null) ??
        [...document.querySelectorAll<HTMLElement>("[data-ob-search-trigger]")].find(
          (el) => el.offsetParent !== null,
        );
      back?.focus({ preventScroll: true });
    };
  }, []);

  // The viewer on top owns Escape and Tab while it is open.
  useFocusTrap(dialog, { onEscape: onClose, enabled: !viewerOpen });

  const open = (e: ObsEntry) => setOpenPath(e.relPath);
  const hasAny =
    result !== null &&
    result.video.length + result.image.length + result.audio.length + result.folders.length > 0;
  const empty =
    result !== null && videos.length + photos.length + audio.length + folders.length === 0;
  const shownVideos = expanded.video ? videos : videos.slice(0, GROUP_CAP);
  const shownAudio = expanded.audio ? audio : audio.slice(0, GROUP_CAP);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center bg-black/70 p-0 outline-hidden max-md:px-safe-0 md:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden border border-border bg-background shadow-(--ob-glow) md:h-[85dvh] md:rounded-(--ob-radius-card)">
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 pb-4 pt-safe-4">
          <Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <Input
            ref={input}
            type="search"
            aria-label="Search photos, videos and audio"
            placeholder="Search photos, videos and audio"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            // Less padding on a phone, so the placeholder is not cut off at 375px.
            className="h-11 border-0 bg-transparent text-base shadow-none focus-visible:ring-0 max-md:px-1"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="touch-target shrink-0 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {hasAny && (
          <div className="shrink-0 border-b border-border px-4 py-2.5">
            <PillSwitch label="Result kind" value={filter} onChange={setFilter} options={FILTERS} />
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-safe-4 pt-4">
          {query.trim() === "" ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Type to search your photos, videos and audio.{" "}
              <span className="touch:hidden">Press / anywhere to open this.</span>
            </p>
          ) : error ? (
            <QueryError title="Search failed" error={error} onRetry={onRetry} />
          ) : pending ? (
            <div role="status" aria-label="Loading" className="space-y-3">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-40" />
            </div>
          ) : empty ? (
            <EmptyState
              size="sm"
              icon={Search}
              title="No matches"
              description="Try a different word, or part of a file or folder name."
            />
          ) : (
            <>
              {folders.length > 0 && (
                <Group title="Folders">
                  <div className="flex flex-wrap gap-2">
                    {folders.map((f) => (
                      <Link
                        key={f.relPath}
                        to={folderHref(f.relPath, rootId)}
                        onClick={onClose}
                        className={cn(
                          OB_CONTROL,
                          "inline-flex max-w-full items-center gap-2 rounded-(--ob-radius-pill) border border-border text-sm hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                        )}
                      >
                        <Folder className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{f.alias ?? f.name}</span>
                      </Link>
                    ))}
                  </div>
                </Group>
              )}
              {videos.length > 0 && (
                <Group title="Videos">
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                    {shownVideos.map((e) => (
                      <div key={e.relPath} className="min-w-0 space-y-1.5">
                        <div className="aspect-video">
                          <EntryTile entry={e} rootId={rootId} onOpen={open} />
                        </div>
                        <GoToFile entry={e} onGo={onGoToFile} className="pointer-coarse:min-h-11" />
                        <PathLinks
                          relPath={e.relPath}
                          rootId={rootId}
                          audio={false}
                          onNavigate={onClose}
                          className="text-muted-foreground"
                        />
                      </div>
                    ))}
                  </div>
                  {shownVideos.length < videos.length && (
                    <ShowAll
                      count={videos.length}
                      onClick={() => setExpanded((x) => ({ ...x, video: true }))}
                    />
                  )}
                </Group>
              )}
              {photos.length > 0 && (
                <Group title="Photos">
                  <JustifiedRows
                    items={photoRows}
                    rowHeight={200}
                    minHeight={110}
                    gap={8}
                    renderItem={(item, _size, index) => (
                      <div className="group relative size-full">
                        <EntryTile
                          entry={item.entry}
                          rootId={rootId}
                          onOpen={open}
                          enterIndex={index}
                        />
                        <div className="absolute inset-x-0 top-0 flex flex-col gap-0.5 rounded-t-xl bg-black/60 px-2 py-1.5 text-white opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 touch:opacity-100">
                          <GoToFile
                            entry={item.entry}
                            onGo={onGoToFile}
                            className="self-start text-white"
                          />
                          <PathLinks
                            relPath={item.entry.relPath}
                            rootId={rootId}
                            audio={false}
                            onNavigate={onClose}
                          />
                        </div>
                      </div>
                    )}
                  />
                </Group>
              )}
              {audio.length > 0 && (
                <Group title="Audio">
                  <ul className="space-y-1">
                    {shownAudio.map((e) => {
                      const active = playingPath === e.relPath && !e.missing;
                      const showPause = active && playing;
                      return (
                        <li
                          key={e.relPath}
                          className={cn(
                            "flex items-center gap-3 rounded-xl px-3 py-2",
                            active && "bg-foreground/5",
                            e.missing && "opacity-40",
                          )}
                        >
                          <button
                            type="button"
                            aria-label={`${showPause ? "Pause" : "Play"} ${e.name}`}
                            aria-disabled={e.missing || undefined}
                            onClick={
                              e.missing
                                ? undefined
                                : () =>
                                    onPlayAudio(
                                      e,
                                      audio.filter((a) => !a.missing),
                                    )
                            }
                            style={{ background: tintFor(e.relPath) }}
                            className={cn(
                              "flex size-12 shrink-0 items-center justify-center rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                              e.missing && "cursor-not-allowed",
                            )}
                          >
                            {showPause ? <Pause className="size-4" /> : <Play className="size-4" />}
                          </button>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="truncate text-sm" title={e.name}>
                              {e.name}
                            </p>
                            <div className="flex items-center gap-3">
                              <GoToFile
                                entry={e}
                                onGo={onGoToFile}
                                className="pointer-coarse:min-h-11"
                              />
                              <PathLinks
                                relPath={e.relPath}
                                rootId={rootId}
                                audio
                                onNavigate={onClose}
                                className="text-muted-foreground"
                              />
                            </div>
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {formatDuration(e.duration)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {shownAudio.length < audio.length && (
                    <ShowAll
                      count={audio.length}
                      onClick={() => setExpanded((x) => ({ ...x, audio: true }))}
                    />
                  )}
                </Group>
              )}
            </>
          )}
        </div>
      </div>
      {viewerOpen && (
        <ViewerModal
          entries={viewable}
          index={viewerIndex}
          onIndexChange={(i) => setOpenPath(viewable[i]?.relPath ?? null)}
          onClose={() => setOpenPath(null)}
          rootId={rootId}
        />
      )}
    </div>
  );
}
