import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, FolderOpen } from "lucide-react";
import { ObButton } from "@/components/observatory/ObButton";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AliasEditor } from "@/components/observatory/AliasEditor";
import { CoverPicker } from "@/components/observatory/CoverPicker";
import { EntryTile } from "@/components/observatory/EntryTile";
import { FavoriteFolderTile } from "@/components/observatory/FavoriteFolderTile";
import { FolderCard } from "@/components/observatory/FolderCard";
import { FolderHero } from "@/components/observatory/FolderHero";
import { JustifiedRows } from "@/components/observatory/JustifiedRows";
import { useGridSize } from "@/hooks/observatory/useGridSize";
import { FlowGrid } from "@/components/FlowGrid";
import { FOLDER_GAP, folderColumnCount, GRID_SIZES } from "@/lib/observatoryGrid";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ObservatoryControls } from "@/components/observatory/ObservatoryControls";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerModal } from "@/components/observatory/ViewerModal";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useFavoriteFolders } from "@/hooks/observatory/useFavoriteFolders";
import { useFocusEntry } from "@/hooks/observatory/useFocusEntry";
import { useFolderAlias } from "@/hooks/observatory/useFolderAlias";
import { useFolderCover } from "@/hooks/observatory/useFolderCover";
import { useSetFavorite } from "@/hooks/observatory/useSetFavorite";
import { useLibraryView } from "@/hooks/observatory/useLibraryView";
import { usePageScrollTop } from "@/hooks/observatory/usePageScrollTop";
import { useDetectionsBar } from "@/hooks/observatory/useDetectionsBar";
import { useViewer } from "@/hooks/observatory/useViewer";
import { folderLabel, parentOf } from "@/lib/observatoryGroups";
import { entryAspect } from "@/lib/observatoryMedia";
import type { ObsEntry } from "@/types/observatory";

const SHELL = "mx-auto max-w-[1536px] space-y-5 px-4 py-6";

function LoadingState() {
  return (
    <div role="status" aria-label="Loading" className={SHELL}>
      <Skeleton className="h-48 rounded-(--ob-radius-card)" />
      <Skeleton className="h-8 w-80" />
      <Skeleton className="h-64" />
    </div>
  );
}

const toRows = (list: ObsEntry[]) =>
  list.map((entry) => ({ id: entry.relPath, aspect: entryAspect(entry), entry }));

export function Folders() {
  const v = useLibraryView();
  const topRef = usePageScrollTop(v.path);
  const [aliasOpen, setAliasOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const { rootId, isLoading, error, refetch } = useCurrentRoot();
  const { folder } = v;
  const setFavorite = useSetFavorite();
  const setAlias = useFolderAlias();
  const setCover = useFolderCover();
  const favoriteFolders = useFavoriteFolders(v.favoriteGroups.length > 0, rootId);

  const { mutate: mutateFavorite } = setFavorite;
  const toggleFavorite = useCallback(
    (e: ObsEntry) => mutateFavorite({ relPath: e.relPath, on: !e.favorite }),
    [mutateFavorite],
  );
  // From a favorites view, a folder link means "show me that folder", not more favorites.
  const { openFolder, setBrowse } = v;
  const goToFolder = useCallback(
    (relPath: string, opts?: { replace?: boolean }) => {
      setBrowse("browse");
      openFolder(relPath, opts);
    },
    [openFolder, setBrowse],
  );

  const rows = useMemo(() => toRows(v.entries), [v.entries]);
  const favoriteRows = useMemo(() => toRows(v.favoriteEntries), [v.favoriteEntries]);

  // What the viewer steps through, in display order; missing files are never openable.
  const viewable = useMemo(() => {
    const shown =
      v.browse === "browse"
        ? v.entries
        : v.favoritesLayout === "all"
          ? v.favoriteEntries
          : v.openFavoriteGroup
            ? v.openFavoriteGroup.entries
            : v.favoriteGroups.flatMap((g) => g.entries);
    return shown.filter((e) => !e.missing);
  }, [
    v.browse,
    v.entries,
    v.favoritesLayout,
    v.favoriteEntries,
    v.favoriteGroups,
    v.openFavoriteGroup,
  ]);
  const viewer = useViewer(viewable);
  const focusId = useFocusEntry(rows, v.folder.data !== undefined);
  const detectionsBar = useDetectionsBar(
    v.needsDetections,
    v.folder.data?.entries,
    v.path,
    "folder",
  );

  const [gridSize, setGridSize] = useGridSize();
  const grid = GRID_SIZES[gridSize];
  const folderColumnsFor = useCallback(
    (width: number) => folderColumnCount(gridSize, width),
    [gridSize],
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
        <ChooseFolderState what="photos and videos" />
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

  const { folder: open, breadcrumbs, entries: all } = folder.data;
  const { subfolders } = v;
  const coverPath = open.cover;

  return (
    <div ref={topRef} className={SHELL}>
      <FolderHero
        folder={open}
        rootId={rootId}
        breadcrumbs={breadcrumbs}
        coverPath={coverPath}
        onNavigate={v.openFolder}
        onRename={() => setAliasOpen(true)}
        onChooseCover={() => setCoverOpen(true)}
        onReset={() => {
          setAlias.mutate({ folder: open.relPath, name: null });
          setCover.mutate({ folder: open.relPath, relPath: null });
        }}
      />
      <AliasEditor
        open={aliasOpen}
        onOpenChange={setAliasOpen}
        folderName={open.name}
        alias={open.alias}
        onSave={(name) => setAlias.mutate({ folder: open.relPath, name })}
      />
      <CoverPicker
        open={coverOpen}
        onOpenChange={setCoverOpen}
        entries={all}
        rootId={rootId}
        cover={open.coverPicked ? open.cover : null}
        onChoose={(relPath) => setCover.mutate({ folder: open.relPath, relPath })}
      />
      <ObservatoryControls
        browse={v.browse}
        onBrowse={v.setBrowse}
        feed={viewable.length > 0}
        onFeed={() => {
          const first = viewable[0];
          if (first) viewer.openFeed(first);
        }}
        favoritesLayout={v.favoritesLayout}
        onFavoritesLayout={v.setFavoritesLayout}
        kind={v.kind}
        onKind={v.setKind}
        search={v.search}
        onSearch={v.setSearch}
        sort={v.sort}
        onSort={v.setSort}
        sortDir={v.sortDir}
        onSortDir={v.toggleSortDir}
        favoritesFirst={v.favoritesFirst}
        onFavoritesFirst={v.toggleFavoritesFirst}
        gridSize={gridSize}
        onGridSize={setGridSize}
        showSort={
          v.browse === "browse"
            ? all.some((e) => e.kind !== "audio")
            : (v.favorites.data?.length ?? 0) > 0
        }
        registry={v.registry}
        builder={v.builder}
      />

      {detectionsBar && <ScanMissingBar {...detectionsBar} />}

      {v.browse === "browse" ? (
        <>
          {subfolders.length > 0 && (
            <FlowGrid
              mode="grid"
              items={subfolders}
              getKey={(f) => f.relPath}
              columns={folderColumnsFor}
              gap={FOLDER_GAP}
              itemHeight={200}
              itemAspectRatio={4 / 3}
              renderItem={(f, i) => (
                <FolderCard folder={f} rootId={rootId} index={i} onOpen={v.openFolder} />
              )}
            />
          )}
          {rows.length > 0 ? (
            <JustifiedRows
              items={rows}
              rowHeight={grid.rowHeight}
              minHeight={grid.minHeight}
              gap={8}
              scrollToId={focusId}
              renderItem={(item, _size, index) => (
                <EntryTile
                  entry={item.entry}
                  rootId={rootId}
                  onOpen={viewer.open}
                  highlighted={item.id === focusId}
                  enterIndex={index}
                  onToggleFavorite={toggleFavorite}
                />
              )}
            />
          ) : all.length > 0 || (v.filtering && folder.data.subfolders.length > 0) ? (
            <EmptyState
              size="sm"
              icon={FolderOpen}
              title="Nothing matches"
              description="Try a different name or kind, or clear the filters."
            />
          ) : subfolders.length === 0 ? (
            // A folder that holds only subfolders is not empty: the cards above say what is here.
            <EmptyState size="sm" icon={FolderOpen} title="No photos or videos here" />
          ) : null}
        </>
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        v.filtering && (v.favorites.data?.length ?? 0) > 0 ? (
          <EmptyState
            size="sm"
            icon={FolderOpen}
            title="Nothing matches"
            description="Try a different name or kind, or clear the filters."
          />
        ) : (
          <EmptyState size="sm" icon={FolderOpen} title="No favorites here yet" />
        )
      ) : v.favoritesLayout === "all" ? (
        <JustifiedRows
          items={favoriteRows}
          rowHeight={grid.rowHeight}
          minHeight={grid.minHeight}
          gap={8}
          renderItem={(item, _size, index) => {
            const parent = parentOf(item.entry.relPath);
            return (
              <EntryTile
                entry={item.entry}
                rootId={rootId}
                onOpen={viewer.open}
                enterIndex={index}
                onToggleFavorite={toggleFavorite}
                folder={{
                  label: folderLabel(parent, favoriteFolders),
                  onOpen: () => goToFolder(parent),
                }}
              />
            );
          }}
        />
      ) : v.openFavoriteGroup ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ObButton variant="ghost" size="sm" onClick={() => v.setFavoritesIn(null)}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              All favorite folders
            </ObButton>
            <h2 className="min-w-0 truncate text-sm font-medium">
              {folderLabel(v.openFavoriteGroup.relPath, favoriteFolders)}
            </h2>
            <ObButton
              variant="outline"
              size="sm"
              onClick={() => goToFolder(v.openFavoriteGroup!.relPath)}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              Open folder
            </ObButton>
          </div>
          <JustifiedRows
            items={toRows(v.openFavoriteGroup.entries)}
            rowHeight={grid.rowHeight}
            minHeight={grid.minHeight}
            gap={8}
            renderItem={(item, _size, index) => (
              <EntryTile
                entry={item.entry}
                rootId={rootId}
                onOpen={viewer.open}
                enterIndex={index}
                onToggleFavorite={toggleFavorite}
              />
            )}
          />
        </>
      ) : (
        <FlowGrid
          mode="grid"
          items={v.favoriteGroups}
          getKey={(g) => g.relPath}
          columns={folderColumnsFor}
          gap={FOLDER_GAP}
          itemHeight={200}
          itemAspectRatio={4 / 3}
          // The name and count under the collage, less the height its side padding takes off it.
          itemChromeHeight={46}
          renderItem={(g, i) => {
            const known = favoriteFolders.get(g.relPath);
            return (
              <FavoriteFolderTile
                label={folderLabel(g.relPath, favoriteFolders)}
                rootId={rootId}
                entries={g.entries}
                color={known?.color ?? null}
                index={i}
                onOpen={() => v.setFavoritesIn(g.relPath)}
              />
            );
          }}
        />
      )}
      {viewer.index !== null && (
        <ViewerModal
          entries={viewer.entries}
          index={viewer.index}
          onIndexChange={(i) => viewer.step(i - (viewer.index ?? i))}
          onClose={viewer.close}
          rootId={rootId}
          onToggleFavorite={toggleFavorite}
          feed={viewer.feed}
          onFeedChange={viewer.setFeed}
          getFolder={(i) => {
            const e = viewer.entries[i];
            if (!e) return null;
            // Browsing, every file is in the open folder: tapping it just leaves Feed.
            if (v.browse === "browse") {
              return { label: open.alias ?? open.name, onOpen: viewer.close };
            }
            const parent = parentOf(e.relPath);
            return {
              label: folderLabel(parent, favoriteFolders),
              onOpen: () => goToFolder(parent, { replace: true }),
            };
          }}
        />
      )}
    </div>
  );
}
