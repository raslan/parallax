import { useCallback, useMemo, useState } from "react";
import { FolderOpen } from "lucide-react";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { ScanBar } from "@/components/observatory/ScanBar";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AliasEditor } from "@/components/observatory/AliasEditor";
import { CoverPicker } from "@/components/observatory/CoverPicker";
import { EntryTile } from "@/components/observatory/EntryTile";
import { FavoriteFolderTile } from "@/components/observatory/FavoriteFolderTile";
import { FilterSheet } from "@/components/observatory/FilterSheet";
import { FolderCard } from "@/components/observatory/FolderCard";
import { FolderHero } from "@/components/observatory/FolderHero";
import { JustifiedRows } from "@/components/observatory/JustifiedRows";
import { LibraryControls } from "@/components/observatory/LibraryControls";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerModal } from "@/components/observatory/ViewerModal";
import { useFavoriteFolders } from "@/hooks/observatory/useFavoriteFolders";
import { useFocusEntry } from "@/hooks/observatory/useFocusEntry";
import { useFolderAlias } from "@/hooks/observatory/useFolderAlias";
import { useFolderCover } from "@/hooks/observatory/useFolderCover";
import { useSetFavorite } from "@/hooks/observatory/useSetFavorite";
import { useLibraryView } from "@/hooks/observatory/useLibraryView";
import { useScrollTopOnChange } from "@/hooks/observatory/useScrollTopOnChange";
import { useViewer } from "@/hooks/observatory/useViewer";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { folderLabel, parentOf } from "@/lib/observatoryGroups";
import { entryAspect } from "@/lib/observatoryMedia";
import type { ObsEntry } from "@/types/observatory";

const SHELL = "mx-auto max-w-7xl space-y-5 px-4 py-6";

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

export function Library() {
  const v = useLibraryView();
  const topRef = useScrollTopOnChange(v.path);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const desktop = useMediaQuery("(min-width: 768px)");
  const [aliasOpen, setAliasOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const { root, folder } = v;
  const setFavorite = useSetFavorite();
  const setAlias = useFolderAlias();
  const setCover = useFolderCover();
  const favoriteFolders = useFavoriteFolders(v.favoriteGroups.length > 0);

  const { mutate: mutateFavorite } = setFavorite;
  const toggleFavorite = useCallback(
    (e: ObsEntry) => mutateFavorite({ relPath: e.relPath, on: !e.favorite }),
    [mutateFavorite],
  );
  // From a favorites view, a folder link means "show me that folder", not more favorites.
  const { openFolder, setBrowse } = v;
  const goToFolder = useCallback(
    (relPath: string) => {
      setBrowse("browse");
      openFolder(relPath);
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
          : v.favoriteGroups.flatMap((g) => g.entries);
    return shown.filter((e) => !e.missing);
  }, [v.browse, v.entries, v.favoritesLayout, v.favoriteEntries, v.favoriteGroups]);
  const viewer = useViewer(viewable);
  const focusId = useFocusEntry(rows, v.folder.data !== undefined);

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

  const { folder: open, breadcrumbs, subfolders, entries: all } = folder.data;
  // A cover you chose wins the hero; otherwise its newest file, then the automatic cover.
  const coverPath = open.coverPicked
    ? open.cover
    : (open.latest ??
      open.cover ??
      all.find((e) => e.kind !== "audio" && !e.missing)?.relPath ??
      null);

  return (
    <div ref={topRef} className={SHELL}>
      <ScanBar />
      <FolderHero
        folder={open}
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
        cover={open.coverPicked ? open.cover : null}
        onChoose={(relPath) => setCover.mutate({ folder: open.relPath, relPath })}
      />
      <LibraryControls
        browse={v.browse}
        onBrowse={v.setBrowse}
        favoritesLayout={v.favoritesLayout}
        onFavoritesLayout={v.setFavoritesLayout}
        kind={v.kind}
        onKind={v.setKind}
        sort={v.sort}
        onSort={v.setSort}
        filterCount={v.builder.clauses.length}
        onOpenFilters={() => setFiltersOpen(true)}
      />
      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        phone={!desktop}
        clauses={v.builder.clauses}
        fieldsByKey={v.builder.fieldsByKey}
        onAdd={v.builder.addClause}
        onRemove={v.builder.removeClause}
        onUpdate={v.builder.updateClause}
        onClear={() => v.builder.clauses.forEach((c) => v.builder.removeClause(c.id))}
      />

      {v.browse === "browse" ? (
        <>
          {subfolders.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
              {subfolders.map((f, i) => (
                <FolderCard key={f.relPath} folder={f} index={i} onOpen={v.openFolder} />
              ))}
            </div>
          )}
          {rows.length > 0 ? (
            <JustifiedRows
              items={rows}
              rowHeight={180}
              minHeight={110}
              gap={8}
              scrollToId={focusId}
              renderItem={(item, _size, index) => (
                <EntryTile
                  entry={item.entry}
                  onOpen={viewer.open}
                  highlighted={item.id === focusId}
                  enterIndex={index}
                  onToggleFavorite={toggleFavorite}
                />
              )}
            />
          ) : all.length > 0 ? (
            <EmptyState
              size="sm"
              icon={FolderOpen}
              title="Nothing matches"
              description="Try a different kind or clear the filters."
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
        <EmptyState size="sm" icon={FolderOpen} title="No favorites here yet" />
      ) : v.favoritesLayout === "all" ? (
        <JustifiedRows
          items={favoriteRows}
          rowHeight={180}
          minHeight={110}
          gap={8}
          renderItem={(item, _size, index) => {
            const parent = parentOf(item.entry.relPath);
            return (
              <EntryTile
                entry={item.entry}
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
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {v.favoriteGroups.map((g, i) => {
            const known = favoriteFolders.get(g.relPath);
            return (
              <FavoriteFolderTile
                key={g.relPath}
                label={folderLabel(g.relPath, favoriteFolders)}
                entries={g.entries}
                image={
                  known ? (known.coverPicked ? known.cover : (known.latest ?? known.cover)) : null
                }
                color={known?.color ?? null}
                index={i}
                onOpen={() => goToFolder(g.relPath)}
              />
            );
          })}
        </div>
      )}
      {viewer.index !== null && (
        <ViewerModal
          entries={viewable}
          index={viewer.index}
          onIndexChange={(i) => viewer.step(i - (viewer.index ?? i))}
          onClose={viewer.close}
          onToggleFavorite={toggleFavorite}
        />
      )}
    </div>
  );
}
