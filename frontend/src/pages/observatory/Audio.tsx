import { FolderOpen, Library as LibraryIcon, Music } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { AudioFolderRow } from "@/components/observatory/AudioFolderRow";
import { AudioRow } from "@/components/observatory/AudioRow";
import { PillSwitch } from "@/components/observatory/PillSwitch";
import { Skeleton } from "@/components/ui/skeleton";
import { useAudioPeaks } from "@/hooks/observatory/useAudioPeaks";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useAudioView } from "@/hooks/observatory/useAudioView";
import type { ObsEntry } from "@/types/observatory";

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

/** One row that loads its own peaks; `list` is the queue a click plays from. */
function PlayableRow({ entry, list }: { entry: ObsEntry; list: ObsEntry[] }) {
  const player = useAudioPlayer();
  const peaks = useAudioPeaks(entry.missing ? null : entry.relPath);
  const current = player.current?.relPath === entry.relPath;
  return (
    <AudioRow
      entry={entry}
      peaks={peaks}
      current={current}
      playing={player.playing}
      position={player.position}
      duration={player.duration}
      subscribe={player.subscribe}
      onPlay={() => {
        if (current) {
          player.toggle();
          return;
        }
        // Missing files are never queued, so the index is taken within the playable ones.
        const queue = list.filter((e) => !e.missing);
        player.playQueue(
          queue,
          queue.findIndex((e) => e.relPath === entry.relPath),
        );
      }}
    />
  );
}

export function Audio() {
  const v = useAudioView();
  const { root, folder } = v;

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
          <div className="space-y-1">
            {subfolders.map((f) => (
              <AudioFolderRow key={f.relPath} folder={f} onOpen={v.openFolder} />
            ))}
            {entries.map((e) => (
              <PlayableRow key={e.relPath} entry={e} list={entries} />
            ))}
          </div>
        )
      ) : v.favorites.isPending ? (
        <Skeleton role="status" aria-label="Loading" className="h-64" />
      ) : v.favorites.isError ? (
        <QueryError error={v.favorites.error} onRetry={() => v.favorites.refetch()} />
      ) : v.favoriteEntries.length === 0 ? (
        <EmptyState size="sm" icon={Music} title="No favorite recordings yet" />
      ) : (
        <div className="space-y-1">
          {v.favoriteEntries.map((e) => (
            <PlayableRow key={e.relPath} entry={e} list={v.favoriteEntries} />
          ))}
        </div>
      )}
    </div>
  );
}
