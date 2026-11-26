import { useCallback, useMemo, type ComponentProps } from "react";
import { FolderOpen, Library as LibraryIcon, Music } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AudioFolderRow } from "@/components/observatory/AudioFolderRow";
import { AudioRow } from "@/components/observatory/AudioRow";
import { PillSwitch } from "@/components/observatory/PillSwitch";
import { VirtualList } from "@/components/observatory/VirtualList";
import { Skeleton } from "@/components/ui/skeleton";
import { useAudioPeaks } from "@/hooks/observatory/useAudioPeaks";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useAudioPosition } from "@/hooks/observatory/useAudioPosition";
import { useAudioView } from "@/hooks/observatory/useAudioView";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { ObsEntry, ObsFolder } from "@/types/observatory";

const SHELL = "mx-auto max-w-5xl space-y-5 px-4 py-6";

function LoadingState() {
  return (
    <div role="status" aria-label="Loading" className={SHELL}>
      <Skeleton className="h-16 w-80" />
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64" />
    </div>
  );
}

const ROW_HEIGHT = 60;
const NO_FOLDERS: ObsFolder[] = [];

type ListRow = { id: string; folder: ObsFolder } | { id: string; entry: ObsEntry };

/** The row of the file the player has loaded: the only one that follows the position ticks. */
function CurrentRow(props: Omit<ComponentProps<typeof AudioRow>, "position" | "duration">) {
  const { position, duration } = useAudioPosition();
  return <AudioRow {...props} position={position} duration={duration} />;
}

/** One row that loads its own peaks (only when its strip shows); `list` is the queue a click plays from. */
function PlayableRow({
  entry,
  list,
  strip,
}: {
  entry: ObsEntry;
  list: ObsEntry[];
  strip: boolean;
}) {
  const player = useAudioPlayer();
  const peaks = useAudioPeaks(entry.missing || !strip ? null : entry.relPath);
  const current = player.current?.relPath === entry.relPath;
  const { toggle, playQueue } = player;
  const onPlay = useCallback(() => {
    if (current) {
      toggle();
      return;
    }
    // Missing files are never queued, so the index is taken within the playable ones.
    const queue = list.filter((e) => !e.missing);
    playQueue(
      queue,
      queue.findIndex((e) => e.relPath === entry.relPath),
    );
  }, [current, toggle, playQueue, list, entry.relPath]);
  const props = {
    entry,
    peaks,
    strip,
    current,
    playing: current && player.playing,
    subscribe: player.subscribe,
    onPlay,
  };
  return current ? <CurrentRow {...props} /> : <AudioRow {...props} position={0} duration={0} />;
}

/** Subfolders then recordings, virtualised so only the rows on screen mount (and fetch peaks). */
function AudioList({
  subfolders,
  entries,
  onOpenFolder,
  strip,
}: {
  subfolders: ObsFolder[];
  entries: ObsEntry[];
  onOpenFolder: (relPath: string) => void;
  strip: boolean;
}) {
  const rows = useMemo<ListRow[]>(
    () => [
      ...subfolders.map((folder) => ({ id: `d:${folder.relPath}`, folder })),
      ...entries.map((entry) => ({ id: `f:${entry.relPath}`, entry })),
    ],
    [subfolders, entries],
  );
  return (
    <VirtualList
      items={rows}
      rowHeight={ROW_HEIGHT}
      renderItem={(row) =>
        "folder" in row ? (
          <AudioFolderRow folder={row.folder} onOpen={onOpenFolder} />
        ) : (
          <PlayableRow entry={row.entry} list={entries} strip={strip} />
        )
      }
    />
  );
}

export function Audio() {
  const v = useAudioView();
  const { root, folder } = v;
  // The waveform strip needs room; below `sm` it is not drawn and its peaks are not fetched.
  const strip = useMediaQuery("(min-width: 640px)");

  if (root.isPending) return <LoadingState />;
  if (root.isError) {
    return (
      <div className={SHELL}>
        <QueryError error={root.error} onRetry={() => root.refetch()} />
      </div>
    );
  }
  if (!root.data.root) {
    return (
      <div className={SHELL}>
        <EmptyState
          icon={LibraryIcon}
          title="No library folder yet"
          description="Once a folder is chosen as the Observatory root, its recordings appear here."
        />
      </div>
    );
  }
  if (folder.isPending) return <LoadingState />;
  if (folder.isError) {
    return (
      <div className={SHELL}>
        <QueryError
          title="Couldn't open this folder"
          error={folder.error}
          onRetry={() => folder.refetch()}
        />
      </div>
    );
  }

  const { folder: open, breadcrumbs, subfolders, entries } = folder.data;
  const counts = [
    open.counts.folders ? `${open.counts.folders} folders` : null,
    `${open.counts.audio} files`,
  ].filter(Boolean);

  return (
    <div className={SHELL}>
      <header className="space-y-1">
        {breadcrumbs.length > 1 && (
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap gap-x-1 text-xs text-muted-foreground"
          >
            {breadcrumbs.slice(0, -1).map((c) => (
              <span key={c.relPath} className="flex gap-1">
                <button
                  type="button"
                  className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => v.openFolder(c.relPath)}
                >
                  {c.name}
                </button>
                <span aria-hidden>/</span>
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-3xl font-light tracking-tight">{open.alias ?? open.name}</h1>
        <p className="text-xs text-muted-foreground">{counts.join(", ")}</p>
      </header>

      <PillSwitch
        label="Browse or Favorites"
        value={v.browse}
        onChange={v.setBrowse}
        options={[
          { id: "browse", label: "Browse" },
          { id: "favorites", label: "Favorites" },
        ]}
      />

      {v.browse === "browse" ? (
        subfolders.length === 0 && entries.length === 0 ? (
          <EmptyState size="sm" icon={FolderOpen} title="No recordings here" />
        ) : (
          <AudioList
            subfolders={subfolders}
            entries={entries}
            onOpenFolder={v.openFolder}
            strip={strip}
          />
        )
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        <EmptyState size="sm" icon={Music} title="No favorite recordings yet" />
      ) : (
        <AudioList
          subfolders={NO_FOLDERS}
          entries={v.favoriteEntries}
          onOpenFolder={v.openFolder}
          strip={strip}
        />
      )}
    </div>
  );
}
