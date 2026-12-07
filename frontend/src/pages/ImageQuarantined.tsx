import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderX, Loader2, Trash2, RotateCcw, ChevronDown, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { GridSkeleton } from "@/components/Skeletons";
import { Button } from "@/components/ui/button";
import { LiveBadge } from "@/components/LiveBadge";
import { toast } from "sonner";
import { imageApi, qk } from "@/lib/api";
import { errorDetail } from "@/lib/api/client";
import { useLiveClips } from "@/hooks/useLiveClips";
import { countGoingClips, liveClipConfirmNote } from "@/lib/liveClips";
import type { ImageFile } from "@/types/image";
import { formatSize, describeSelection } from "@/lib/format";
import { StatPanel } from "@/components/StatPanel";
import { useConfirm } from "@/hooks/useConfirm";
import { IconButton } from "@/components/IconButton";
import { Tip } from "@/components/Tip";
import { TapHint } from "@/components/TapHint";
import { PageTitle } from "@/components/PageTitle";
import { FlowGrid } from "@/components/FlowGrid";
import { cn } from "@/lib/utils";

const REPLACE_NOTE =
  "If there is a processed copy of it in the library (from Compress or Upscale), it will be replaced.";

// ── Per-library group ─────────────────────────────────────────────────────────

function LibraryGroup({
  libraryName,
  entries,
  onRefresh,
}: {
  libraryName: string;
  entries: ImageFile[];
  onRefresh: () => void;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(true);
  const [deletingAll, setDeletingAll] = useState(false);
  const [restoringAll, setRestoringAll] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());

  const totalSize = entries.reduce((s, e) => s + e.size, 0);
  const { clips: liveClips, ready: liveReady } = useLiveClips(entries.map((e) => e.id));
  const withNote = (text: string, ids: number[]) => {
    const note = liveClipConfirmNote(countGoingClips(ids, liveClips), liveReady);
    return note ? `${text} ${note}` : text;
  };
  const allIds = entries.map((e) => e.id);

  const setIdBusy = (id: number, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const handleRestore = async (img: ImageFile) => {
    if (
      !(await confirm({
        title: "Restore image?",
        description: withNote(`Restore "${img.filename}"? ${REPLACE_NOTE}`, [img.id]),
        confirmText: "Restore",
      }))
    )
      return;
    setIdBusy(img.id, true);
    try {
      await imageApi.restoreImage(img.id);
      onRefresh();
    } catch (e) {
      toast.error(errorDetail(e, "Could not restore the image"));
    } finally {
      setIdBusy(img.id, false);
    }
  };

  const handleDelete = async (img: ImageFile) => {
    if (
      !(await confirm({
        title: "Delete image?",
        description: withNote(`Permanently delete "${img.filename}"? This cannot be undone.`, [
          img.id,
        ]),
        confirmText: "Delete",
        destructive: true,
      }))
    )
      return;
    setIdBusy(img.id, true);
    try {
      await imageApi.deleteImage(img.id);
      onRefresh();
    } catch {
      /* ignore */
    } finally {
      setIdBusy(img.id, false);
    }
  };

  const handleRestoreAll = async () => {
    if (
      !(await confirm({
        title: "Restore all images?",
        description: withNote(
          `Restore all ${describeSelection(entries.length, "image", totalSize)} in "${libraryName}" to their library? ${REPLACE_NOTE}`,
          allIds,
        ),
        confirmText: "Restore all",
      }))
    )
      return;
    setRestoringAll(true);
    try {
      const { skipped } = await imageApi.restoreBulk(entries.map((img) => img.id));
      if (skipped > 0) {
        toast.warning(
          `${skipped} ${skipped === 1 ? "image was" : "images were"} not restored because another file already has the name.`,
        );
      }
      onRefresh();
    } finally {
      setRestoringAll(false);
    }
  };

  const handleDeleteAll = async () => {
    if (
      !(await confirm({
        title: "Delete all images?",
        description: withNote(
          `Permanently delete all ${describeSelection(entries.length, "image", totalSize)} in "${libraryName}"? This cannot be undone.`,
          allIds,
        ),
        confirmText: "Delete all",
        destructive: true,
      }))
    )
      return;
    setDeletingAll(true);
    try {
      await imageApi.deleteBulk(entries.map((img) => img.id));
      onRefresh();
    } finally {
      setDeletingAll(false);
    }
  };

  return (
    <Card className="@container">
      <div
        className="flex items-center justify-between px-4 md:px-5 py-3.5 cursor-pointer select-none @max-xl:flex-wrap @max-xl:gap-y-2"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-center gap-3 min-w-0 @max-xl:w-full">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          {/* Narrow, the counts go under the library's name. */}
          <div className="flex min-w-0 flex-col gap-0.5 @xl:flex-row @xl:items-center @xl:gap-3">
            <span className="text-sm font-medium truncate">{libraryName}</span>
            <span className="text-xs text-muted-foreground shrink-0">
              {entries.length} {entries.length === 1 ? "image" : "images"} · {formatSize(totalSize)}
            </span>
          </div>
        </div>
        <div
          className="flex items-center gap-1 shrink-0 ml-4 @max-xl:ml-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="sm"
            variant="ghost"
            className="text-xs text-muted-foreground hover:text-foreground pointer-coarse:h-11"
            disabled={restoringAll || deletingAll}
            onClick={handleRestoreAll}
          >
            {restoringAll ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
            )}
            Restore all
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-xs text-muted-foreground hover:text-destructive pointer-coarse:h-11"
            disabled={deletingAll || restoringAll}
            onClick={handleDeleteAll}
          >
            {deletingAll ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            )}
            Delete all
          </Button>
        </div>
      </div>

      {open && (
        <CardContent className="pt-0 pb-1 px-0">
          <div className="border-t border-border">
            <FlowGrid
              mode="list"
              dynamicHeight
              items={entries}
              getKey={(img) => img.id}
              itemHeight={61}
              renderItem={(img, i) => {
                const busy = busyIds.has(img.id);
                return (
                  <div
                    className={cn(
                      "flex items-center gap-4 px-4 md:px-5 py-3",
                      i > 0 && "border-t border-border",
                    )}
                  >
                    {/* Narrow, the size goes under the filename. */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1 @xl:contents">
                      <div className="min-w-0 @xl:flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <TapHint content={img.path}>
                            <p className="text-sm truncate" title={img.path}>
                              {img.filename}
                            </p>
                          </TapHint>
                          {img.id in liveClips && <LiveBadge className="shrink-0" />}
                        </div>
                        <TapHint content={img.path}>
                          <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">
                            {img.path}
                          </p>
                        </TapHint>
                      </div>

                      <span className="text-xs text-muted-foreground shrink-0 font-mono tabular-nums">
                        {formatSize(img.size)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Tip label="Restore image">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground pointer-coarse:size-11"
                          aria-label="Restore image"
                          disabled={busy}
                          onClick={() => handleRestore(img)}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </Tip>
                      <Tip label="Permanently delete image">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive pointer-coarse:size-11"
                          aria-label="Permanently delete image"
                          disabled={busy}
                          onClick={() => handleDelete(img)}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </Tip>
                    </div>
                  </div>
                );
              }}
            />
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function ImageQuarantined() {
  const queryClient = useQueryClient();
  const {
    data: quarantined,
    isLoading: loading,
    isFetching,
    error: listError,
    refetch: refetchQuarantined,
  } = useQuery({
    queryKey: qk.imageQuarantined(),
    queryFn: () => imageApi.listQuarantined(),
  });
  const { data: libraries = [] } = useQuery({
    queryKey: qk.imageLibraries(),
    queryFn: () => imageApi.listLibraries(),
  });
  const images = quarantined ?? [];

  const load = () => {
    queryClient.invalidateQueries({ queryKey: qk.imageQuarantined() });
    queryClient.invalidateQueries({ queryKey: qk.imageLibraries() });
  };

  const byLibrary = (() => {
    const libMap = Object.fromEntries(libraries.map((l) => [l.id, l.name]));
    const acc: Record<number, { id: number; name: string; entries: ImageFile[] }> = {};
    for (const img of images) {
      if (!acc[img.library_id]) {
        acc[img.library_id] = {
          id: img.library_id,
          name: libMap[img.library_id] ?? `Library ${img.library_id}`,
          entries: [],
        };
      }
      acc[img.library_id]!.entries.push(img);
    }
    return Object.values(acc);
  })();

  const totalSize = images.reduce((s, img) => s + img.size, 0);
  const hasEntries = images.length > 0;

  return (
    <div className="p-4 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <PageTitle>Quarantine</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Images moved to quarantine from content review. Restore to return them, or delete
            permanently.
          </p>
        </div>
        <IconButton
          label="Refresh"
          onClick={load}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <Loader2 className={`h-4 w-4 ${isFetching ? "animate-spin" : "opacity-0"}`} />
        </IconButton>
      </div>

      {/* Summary stats */}
      {hasEntries && (
        <StatPanel
          stats={[
            { label: "Quarantined", value: `${images.length}` },
            { label: "Total size", value: formatSize(totalSize) },
          ]}
        />
      )}

      {/* Content */}
      {loading && !hasEntries ? (
        <GridSkeleton />
      ) : listError && !quarantined ? (
        <QueryError error={listError} onRetry={() => void refetchQuarantined()} />
      ) : !hasEntries ? (
        <EmptyState
          icon={FolderX}
          title="No quarantined images"
          description="Images flagged in content review will appear here. You can restore or permanently delete them."
        />
      ) : (
        <div className="space-y-3">
          {byLibrary.map((group) => (
            <LibraryGroup
              key={group.id}
              libraryName={group.name}
              entries={group.entries}
              onRefresh={load}
            />
          ))}
        </div>
      )}
    </div>
  );
}
