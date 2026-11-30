import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, FolderOpen, MoreHorizontal, Music } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AliasEditor } from "@/components/observatory/AliasEditor";
import { AudioFolderRow } from "@/components/observatory/AudioFolderRow";
import { AudioRow } from "@/components/observatory/AudioRow";
import { FilterSheet } from "@/components/observatory/FilterSheet";
import { ObservatoryControls } from "@/components/observatory/ObservatoryControls";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useAudioPosition } from "@/hooks/observatory/useAudioPosition";
import { useAudioKeys } from "@/hooks/observatory/useAudioKeys";
import { useAudioView } from "@/hooks/observatory/useAudioView";
import { useFolderAlias } from "@/hooks/observatory/useFolderAlias";
import { useFavoriteFolders } from "@/hooks/observatory/useFavoriteFolders";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useFocusEntry } from "@/hooks/observatory/useFocusEntry";
import { useSetFavorite } from "@/hooks/observatory/useSetFavorite";
import { countParts } from "@/lib/observatoryCounts";
import { audioFields } from "@/lib/observatoryFields";
import { folderLabel, parentOf } from "@/lib/observatoryGroups";
import { usePageScrollTop } from "@/hooks/observatory/usePageScrollTop";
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

const NothingMatches = () => (
  <EmptyState
    size="sm"
    icon={FolderOpen}
    title="Nothing matches"
    description="Try a different name, or clear the filters."
  />
);
const NO_FOLDERS: ObsFolder[] = [];

type ListRow = { id: string; folder: ObsFolder } | { id: string; entry: ObsEntry };

/** One recording row; `list` is the queue a click plays from. */
function PlayableRow({
  entry,
  rootId,
  list,
  highlighted,
  folderLabel,
  onOpenFolder,
}: {
  entry: ObsEntry;
  rootId: number;
  list: ObsEntry[];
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
  // The same path in another library is another file.
  const current = player.current?.relPath === entry.relPath && player.queueRootId === rootId;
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
      rootId,
    );
  }, [current, toggle, playQueue, list, entry.relPath, rootId]);
  const props = {
    entry,
    current,
    playing: current && player.playing,
    onPlay,
    onToggleFavorite,
    folder,
    highlighted,
  };
  // One component type for every state, so a row that starts playing keeps its focus and node.
  return <AudioRow {...props} />;
}

/** Subfolders then recordings, virtualised so only the rows on screen mount. */
function AudioList({
  subfolders,
  entries,
  rootId,
  onOpenFolder,
  focusId,
  folders,
}: {
  subfolders: ObsFolder[];
  entries: ObsEntry[];
  rootId: number;
  onOpenFolder: (relPath: string) => void;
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
  const [scroller, scrollParentRef] = useScrollParent();
  return (
    <div ref={scrollParentRef}>
      <VirtualizedGrid
        mode="list"
        items={rows}
        getKey={(row) => row.id}
        itemHeight={ROW_HEIGHT}
        scrollElement={scroller}
        scrollToKey={focusId === null ? null : `f:${focusId}`}
        renderItem={(row) =>
          "folder" in row ? (
            <AudioFolderRow folder={row.folder} onOpen={onOpenFolder} />
          ) : (
            <PlayableRow
              entry={row.entry}
              rootId={rootId}
              list={entries}
              highlighted={row.entry.relPath === focusId}
              folderLabel={folders && folderLabel(parentOf(row.entry.relPath), folders)}
              onOpenFolder={onOpenFolder}
            />
          )
        }
      />
    </div>
  );
}

export function Audio() {
  const v = useAudioView();
  // Arrows seek and step recordings without focusing the waveform first.
  useAudioKeys(useAudioPlayer(), useAudioPosition());
  const topRef = usePageScrollTop(v.path);
  const { rootId, isLoading, error, refetch } = useCurrentRoot();
  const { folder } = v;
  const setAlias = useFolderAlias();
  const [aliasOpen, setAliasOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const desktop = useMediaQuery("(min-width: 768px)");
  const shown = useMemo(
    () =>
      v.browse === "browse"
        ? v.entries
        : v.favoritesLayout === "folders" && v.openFavoriteGroup
          ? v.openFavoriteGroup.entries
          : v.favoriteEntries,
    [v.browse, v.entries, v.favoriteEntries, v.favoritesLayout, v.openFavoriteGroup],
  );
  const favoriteFolders = useFavoriteFolders(v.favoriteGroups.length > 0, rootId);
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

  if (isLoading) return <LoadingState />;
  if (error) {
    return (
      <div className={SHELL}>
        <QueryError error={error} onRetry={refetch} />
      </div>
    );
  }
  if (rootId === null) {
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

  const { folder: open, breadcrumbs } = folder.data;
  const { entries, subfolders } = v;
  const counts = countParts(open.counts, { media: false, audio: "file" });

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
                  className="rounded-sm hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => v.openFolder(c.relPath)}
                >
                  {c.name}
                </button>
                <span aria-hidden>/</span>
              </span>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 truncate text-3xl font-light tracking-tight">
            {open.alias ?? open.name}
          </h1>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Folder options"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => setAliasOpen(true)}>Rename</DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setAlias.mutate({ folder: open.relPath, name: null })}
              >
                Reset name
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <AliasEditor
          open={aliasOpen}
          onOpenChange={setAliasOpen}
          folderName={open.name}
          alias={open.alias}
          onSave={(name) => setAlias.mutate({ folder: open.relPath, name })}
        />
        <p className="text-xs text-muted-foreground">{counts.join(", ")}</p>
      </header>

      <ObservatoryControls
        browse={v.browse}
        onBrowse={v.setBrowse}
        favoritesLayout={v.favoritesLayout}
        onFavoritesLayout={v.setFavoritesLayout}
        search={v.search}
        onSearch={v.setSearch}
        sort={v.sort}
        onSort={v.setSort}
        sortDir={v.sortDir}
        onSortDir={v.toggleSortDir}
        filterCount={v.builder.clauses.length}
        onOpenFilters={() => setFiltersOpen(true)}
        showSort={
          v.browse === "browse" ? folder.data.entries.length > 0 : v.favoriteEntries.length > 0
        }
      />
      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        phone={!desktop}
        registry={audioFields}
        clauses={v.builder.clauses}
        fieldsByKey={v.builder.fieldsByKey}
        onAdd={v.builder.addClause}
        onRemove={v.builder.removeClause}
        onUpdate={v.builder.updateClause}
        onClear={() => v.builder.clauses.forEach((c) => v.builder.removeClause(c.id))}
      />

      {v.browse === "browse" ? (
        subfolders.length === 0 && entries.length === 0 ? (
          v.filtering && (folder.data.entries.length > 0 || folder.data.subfolders.length > 0) ? (
            <NothingMatches />
          ) : (
            <EmptyState size="sm" icon={FolderOpen} title="No recordings here" />
          )
        ) : (
          <AudioList
            subfolders={subfolders}
            entries={entries}
            rootId={rootId}
            onOpenFolder={v.openFolder}
            focusId={focusId}
          />
        )
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        v.filtering && (v.favorites.data?.some((e) => e.kind === "audio") ?? false) ? (
          <NothingMatches />
        ) : (
          <EmptyState size="sm" icon={Music} title="No favorite recordings yet" />
        )
      ) : v.favoritesLayout === "all" ? (
        <AudioList
          subfolders={NO_FOLDERS}
          entries={v.favoriteEntries}
          rootId={rootId}
          onOpenFolder={goToFolder}
          focusId={focusId}
          folders={favoriteFolders}
        />
      ) : v.openFavoriteGroup ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => v.setFavoritesIn(null)}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              All favorite folders
            </Button>
            <h2 className="min-w-0 truncate text-sm font-medium">
              {folderLabel(v.openFavoriteGroup.relPath, favoriteFolders)}
            </h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToFolder(v.openFavoriteGroup!.relPath)}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              Open folder
            </Button>
          </div>
          <AudioList
            subfolders={NO_FOLDERS}
            entries={v.openFavoriteGroup.entries}
            rootId={rootId}
            onOpenFolder={goToFolder}
            focusId={focusId}
          />
        </>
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
                    color: null,
                    counts: { video: 0, image: 0, audio: count, folders: 0 },
                    inside: { video: 0, image: 0, audio: count },
                  }
                }
                detail={`${count} ${count === 1 ? "favorite" : "favorites"}`}
                onOpen={v.setFavoritesIn}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
