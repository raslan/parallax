import { useMemo, useState } from "react";
import { FolderOpen, Library as LibraryIcon } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { EntryTile } from "@/components/observatory/EntryTile";
import { FilterSheet } from "@/components/observatory/FilterSheet";
import { FolderCard } from "@/components/observatory/FolderCard";
import { FolderHero } from "@/components/observatory/FolderHero";
import { JustifiedRows } from "@/components/observatory/JustifiedRows";
import { LibraryControls } from "@/components/observatory/LibraryControls";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerModal } from "@/components/observatory/ViewerModal";
import { useFocusEntry } from "@/hooks/observatory/useFocusEntry";
import { useLibraryView } from "@/hooks/observatory/useLibraryView";
import { useScrollTopOnChange } from "@/hooks/observatory/useScrollTopOnChange";
import { useViewer } from "@/hooks/observatory/useViewer";
import { useMediaQuery } from "@/hooks/useMediaQuery";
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

export function Library() {
  const v = useLibraryView();
  const topRef = useScrollTopOnChange(v.path);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const desktop = useMediaQuery("(min-width: 768px)");
  const { root, folder } = v;

  const rows = useMemo(
    () => v.entries.map((entry) => ({ id: entry.relPath, aspect: entryAspect(entry), entry })),
    [v.entries],
  );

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
        <EmptyState
          icon={LibraryIcon}
          title="No library folder yet"
          description="Once a folder is chosen as the Observatory root, its photos and videos appear here."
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

  const { folder: open, breadcrumbs, subfolders, entries: all } = folder.data;
  const coverPath =
    open.cover ?? all.find((e) => e.kind !== "audio" && !e.missing)?.relPath ?? null;

  const tile = (e: ObsEntry) => (
    <div key={e.relPath} className="aspect-4/3">
      <EntryTile entry={e} onOpen={viewer.open} />
    </div>
  );
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2";

  return (
    <div ref={topRef} className={SHELL}>
      <FolderHero
        folder={open}
        breadcrumbs={breadcrumbs}
        coverPath={coverPath}
        onNavigate={v.openFolder}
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
            <div className="flex gap-3 overflow-x-auto pb-1">
              {subfolders.map((f) => (
                <FolderCard key={f.relPath} folder={f} onOpen={v.openFolder} />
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
              renderItem={(item) => (
                <EntryTile
                  entry={item.entry}
                  onOpen={viewer.open}
                  highlighted={item.id === focusId}
                />
              )}
            />
          ) : (
            <EmptyState
              size="sm"
              icon={FolderOpen}
              title={all.length > 0 ? "Nothing matches" : "No photos or videos here"}
              description={
                all.length > 0 ? "Try a different kind or clear the filters." : undefined
              }
            />
          )}
        </>
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        <EmptyState size="sm" icon={FolderOpen} title="No favorites here yet" />
      ) : v.favoritesLayout === "all" ? (
        <div className={grid}>{v.favoriteEntries.map(tile)}</div>
      ) : (
        v.favoriteGroups.map((g) => (
          <section key={g.relPath} className="space-y-2">
            <h2 className="text-sm text-muted-foreground">{g.relPath || "Library"}</h2>
            <div className={grid}>{g.entries.map(tile)}</div>
          </section>
        ))
      )}
      {viewer.index !== null && (
        <ViewerModal
          entries={viewable}
          index={viewer.index}
          onIndexChange={(i) => viewer.step(i - (viewer.index ?? i))}
          onClose={viewer.close}
        />
      )}
    </div>
  );
}
