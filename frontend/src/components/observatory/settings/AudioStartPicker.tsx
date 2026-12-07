import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { FlowGrid } from "@/components/FlowGrid";
import { ObButton } from "@/components/observatory/ObButton";
import { QueryError } from "@/components/QueryError";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useLibraryActions } from "@/hooks/observatory/useLibraryActions";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsRoot } from "@/types/observatory";

/** A failed change already toasted its message; the rejection needs no second handler. */
const noop = () => {};

/**
 * "Audio starts in": the folder the Audio page opens in for one library, chosen from that
 * library's own folders, with a Clear button to go back to the top.
 */
export function AudioStartPicker({ library }: { library: ObsRoot }) {
  const [open, setOpen] = useState(false);
  const { setAudioStart, pending } = useLibraryActions();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 max-md:basis-full">
        <p className="truncate text-sm font-medium">{library.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          Audio starts in{" "}
          {library.audioStart ? `“${library.audioStart}”` : "the top of the library"}
        </p>
      </div>
      <ObButton
        variant="outline"
        size="sm"
        aria-label={`Choose where audio starts in ${library.name}`}
        onClick={() => setOpen(true)}
        disabled={pending}
      >
        Choose folder
      </ObButton>
      <ObButton
        variant="ghost"
        size="sm"
        aria-label={`Clear where audio starts in ${library.name}`}
        onClick={() => void setAudioStart(library.id, null).catch(noop)}
        disabled={pending || library.audioStart === null}
      >
        Clear
      </ObButton>
      {open && (
        <FolderChoice
          library={library}
          onChoose={(path) => {
            void setAudioStart(library.id, path || null).then(() => setOpen(false), noop);
          }}
          onCancel={() => setOpen(false)}
          busy={pending}
        />
      )}
    </div>
  );
}

function FolderChoice({
  library,
  onChoose,
  onCancel,
  busy,
}: {
  library: ObsRoot;
  onChoose: (path: string) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [path, setPath] = useState(library.audioStart ?? "");
  const view = useQuery({
    queryKey: qk.observatory.folder(path, { kind: "audio" }, library.id),
    queryFn: () => observatoryApi.folder(path, { kind: "audio" }, library.id),
  });
  const title = `Where audio starts in ${library.name}`;
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <FitDialogContent role="dialog" aria-label={title} className="max-w-md" onClose={onCancel}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {view.isError ? (
          <QueryError error={view.error} onRetry={() => void view.refetch()} />
        ) : view.isPending ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-3">
            <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-sm">
              {view.data.breadcrumbs.map((c, i) => (
                <span key={c.relPath} className="flex min-w-0 items-center gap-1">
                  {i > 0 && <ChevronRight className="size-3 text-muted-foreground" aria-hidden />}
                  <button
                    type="button"
                    className="max-w-full truncate rounded px-1 hover:bg-muted pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    onClick={() => setPath(c.relPath)}
                    aria-current={c.relPath === path || undefined}
                  >
                    {i === 0 ? library.name : c.name}
                  </button>
                </span>
              ))}
            </nav>
            <div className="max-h-60 overflow-y-auto rounded-md border border-border">
              {view.data.subfolders.length === 0 && (
                <p className="px-3 py-2 text-sm text-muted-foreground">No folders in here.</p>
              )}
              <FlowGrid
                // A new folder starts at the top of the box.
                key={path}
                mode="list"
                dynamicHeight
                items={view.data.subfolders}
                getKey={(f) => f.relPath}
                itemHeight={36}
                renderItem={(f) => (
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted pointer-coarse:min-h-11"
                    onClick={() => setPath(f.relPath)}
                  >
                    <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">{f.alias ?? f.name}</span>
                  </button>
                )}
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <ObButton variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </ObButton>
          <ObButton
            onClick={() => onChoose(path)}
            disabled={busy || view.isPending || view.isError}
          >
            Use this folder
          </ObButton>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
