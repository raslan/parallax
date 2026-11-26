import { useCallback, useMemo } from "react";
import { FolderOpen, Music } from "lucide-react";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AudioFolderRow } from "@/components/observatory/AudioFolderRow";
import { AudioRow } from "@/components/observatory/AudioRow";
import { PillSwitch } from "@/components/observatory/PillSwitch";
import { VirtualList } from "@/components/observatory/VirtualList";
import { Skeleton } from "@/components/ui/skeleton";
import { useAudioPeaks } from "@/hooks/observatory/useAudioPeaks";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useAudioView } from "@/hooks/observatory/useAudioView";
import { useFavoriteFolders } from "@/hooks/observatory/useFavoriteFolders";
import { useFocusEntry } from "@/hooks/observatory/useFocusEntry";
import { useSetFavorite } from "@/hooks/observatory/useSetFavorite";
import { folderLabel, parentOf } from "@/lib/observatoryGroups";
import { useScrollTopOnChange } from "@/hooks/observatory/useScrollTopOnChange";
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

/** One row that loads its own peaks (only when its strip shows); `list` is the queue a click plays from. */
function PlayableRow({
  entry,
  list,
  strip,
  highlighted,
  folderLabel,
  onOpenFolder,
}: {
  entry: ObsEntry;
  list: ObsEntry[];
  strip: boolean;
  highlighted: boolean;
  /** Set in the flat favorites list: names the folder the recording lives in. */
  folderLabel?: string;
  onOpenFolder: (relPath: string) => void;
}) {
  const player = useAudioPlayer();
  const { mutate: mutateFavorite } = useSetFavorite();
  const onToggleFavorite = useCallback(
    () => mutateFavorite({ relPath: entry.relPath, on: !entry.favorite }),
    [mutateFavorite, entry.relPath, entry.favorite],
  );
  const folder = useMemo(
    () =>
      folderLabel === undefined
        ? undefined
        : { label: folderLabel, onOpen: () => onOpenFolder(parentOf(entry.relPath)) },
    [folderLabel, onOpenFolder, entry.relPath],
  );
  const current = player.current?.relPath === entry.relPath;
  // Peaks are asked for the playing file only: an idle listing makes no waveform requests.
  const peaks = useAudioPeaks(entry.missing || !current || !strip ? null : entry.relPath);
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
    onToggleFavorite,
    folder,
    highlighted,
  };
  // One component type for every state, so a row that starts playing keeps its focus and node.
  return <AudioRow {...props} />;
}

/** Subfolders then recordings, virtualised so only the rows on screen mount (and fetch peaks). */
function AudioList({
  subfolders,
  entries,
  onOpenFolder,
  strip,
  focusId,
  folders,
}: {
  subfolders: ObsFolder[];
  entries: ObsEntry[];
  onOpenFolder: (relPath: string) => void;
  strip: boolean;
  /** Set in the flat favorites list: each row names its folder from here. */
  folders?: Map<string, ObsFolder>;
  /** relPath of the recording a link asked to show: scrolled to and ringed. */
  focusId: string | null;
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
      scrollToId={focusId === null ? null : `f:${focusId}`}
      renderItem={(row) =>
        "folder" in row ? (
          <AudioFolderRow folder={row.folder} onOpen={onOpenFolder} />
        ) : (
          <PlayableRow
            entry={row.entry}
            list={entries}
            strip={strip}
            highlighted={row.entry.relPath === focusId}
            folderLabel={folders && folderLabel(parentOf(row.entry.relPath), folders)}
            onOpenFolder={onOpenFolder}
          />
        )
      }
    />
  );
}

export function Audio() {
  const v = useAudioView();
  const topRef = useScrollTopOnChange(v.path);
  const { root, folder } = v;
  // The waveform strip needs room; below `sm` it is not drawn and its peaks are not fetched.
  const strip = useMediaQuery("(min-width: 640px)");
  const shown = useMemo(
    () => (v.browse === "browse" ? (folder.data?.entries ?? []) : v.favoriteEntries),
    [v.browse, folder.data, v.favoriteEntries],
  );
  const favoriteFolders = useFavoriteFolders(v.favoriteGroups.length > 0);
  // From a favorites view, a folder link means "show me that folder", not more favorites.
  const { openFolder, setBrowse } = v;
  const goToFolder = useCallback(
    (relPath: string) => {
      setBrowse("browse");
      openFolder(relPath);
    },
    [openFolder, setBrowse],
  );
  const focusId = useFocusEntry(
    useMemo(() => shown.map((e) => ({ id: e.relPath })), [shown]),
    v.browse === "browse" ? folder.data !== undefined : !v.favorites.isPending,
  );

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
        <ChooseFolderState what="recordings" />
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
    <div ref={topRef} className={SHELL}>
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
      {v.browse === "favorites" && (
        <PillSwitch
          label="Favorites layout"
          value={v.favoritesLayout}
          onChange={v.setFavoritesLayout}
          options={[
            { id: "folders", label: "By folder" },
            { id: "all", label: "All" },
          ]}
        />
      )}

      {v.browse === "browse" ? (
        subfolders.length === 0 && entries.length === 0 ? (
          <EmptyState size="sm" icon={FolderOpen} title="No recordings here" />
        ) : (
          <AudioList
            subfolders={subfolders}
            entries={entries}
            onOpenFolder={v.openFolder}
            strip={strip}
            focusId={focusId}
          />
        )
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        <EmptyState size="sm" icon={Music} title="No favorite recordings yet" />
      ) : v.favoritesLayout === "all" ? (
        <AudioList
          subfolders={NO_FOLDERS}
          entries={v.favoriteEntries}
          onOpenFolder={goToFolder}
          strip={strip}
          focusId={focusId}
          folders={favoriteFolders}
        />
      ) : (
        <div>
          {v.favoriteGroups.map((g) => {
            const count = g.entries.length;
            const known = favoriteFolders.get(g.relPath);
            return (
              <AudioFolderRow
                key={g.relPath}
                folder={
                  known ?? {
                    relPath: g.relPath,
                    name: folderLabel(g.relPath, favoriteFolders),
                    alias: null,
                    cover: null,
                    coverPicked: false,
                    latest: null,
                    color: null,
                    counts: { video: 0, image: 0, audio: count, folders: 0 },
                  }
                }
                detail={`${count} ${count === 1 ? "favorite" : "favorites"}`}
                onOpen={goToFolder}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
