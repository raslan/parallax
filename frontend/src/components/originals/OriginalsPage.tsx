import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  Loader2,
  Trash2,
  RotateCcw,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/EmptyState";
import { RowContextMenu } from "@/components/RowMenu";
import { buildRowActions } from "@/lib/rowActions";
import { QueryError } from "@/components/QueryError";
import { ListSkeleton } from "@/components/Skeletons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LiveBadge } from "@/components/LiveBadge";
import { toast } from "sonner";
import { errorDetail } from "@/lib/api/client";
import { nameTaken } from "@/lib/api";
import type { OriginalsKind } from "@/lib/originalsKind";
import { toastFailureList } from "@/lib/failureToast";
import { formatSize, describeSelection } from "@/lib/format";
import { StatPanel } from "@/components/StatPanel";
import { useConfirm } from "@/hooks/useConfirm";
import { IconButton } from "@/components/IconButton";
import { Tip } from "@/components/Tip";
import { TapHint } from "@/components/TapHint";
import type { Original as OriginalEntry } from "@/types/original";
import { PageTitle } from "@/components/PageTitle";
import { FlowGrid } from "@/components/FlowGrid";
import { cn } from "@/lib/utils";

function Thumbnail({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-muted">
      {src && !failed && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

function SavingsBadge({ bytes }: { bytes: number | null }) {
  if (bytes === null) return null;
  if (bytes > 0) {
    return (
      <Badge
        variant="secondary"
        className="text-xs text-primary border-primary/20 bg-primary/10 tabular-nums"
      >
        −{formatSize(bytes)}
      </Badge>
    );
  }
  if (bytes < 0) {
    return (
      <Badge
        variant="secondary"
        className="text-xs text-amber-400 border-amber-400/20 bg-amber-400/10 tabular-nums"
      >
        +{formatSize(Math.abs(bytes))}
      </Badge>
    );
  }
  return null;
}

function LibraryGroup({
  kind,
  libraryId,
  libraryName,
  entries,
  onRefresh,
}: {
  kind: OriginalsKind;
  libraryId: number;
  libraryName: string;
  entries: OriginalEntry[];
  onRefresh: () => void;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(true);
  const [deletingAll, setDeletingAll] = useState(false);
  const [restoringAll, setRestoringAll] = useState(false);
  const [busyPaths, setBusyPaths] = useState<Set<string>>(new Set());
  // What Restore all can act on: a backup with a record and a file.
  const restorable = entries.flatMap((e) => (e.id !== null && !e.missing ? [e.id] : []));

  const totalSavings = entries.reduce((s, e) => s + (e.savings_bytes ?? 0), 0);
  const totalOrigSize = entries.reduce((s, e) => s + e.original_size, 0);

  const setPathBusy = (path: string, busy: boolean) => {
    setBusyPaths((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(path);
      } else {
        next.delete(path);
      }
      return next;
    });
  };

  const handleDelete = async (entry: OriginalEntry) => {
    if (
      !(await confirm({
        title: "Delete original?",
        description: `Delete the original "${entry.filename}" from _originals/? This cannot be undone.`,
        confirmText: "Delete",
        destructive: true,
      }))
    )
      return;
    setPathBusy(entry.path, true);
    try {
      if (entry.id === null) await kind.deleteUnrecorded(entry.path);
      else await kind.deleteFile(entry.id);
    } catch (e) {
      toast.error(errorDetail(e, "Could not delete the original"));
    } finally {
      // A failure can mean the list is out of date, so list again either way.
      onRefresh();
      setPathBusy(entry.path, false);
    }
  };

  /** Restore one, offering a numbered name when the file's own is in use. */
  const restoreOne = async (id: number) => {
    try {
      await kind.restore(id, false);
    } catch (e) {
      const taken = nameTaken(e);
      if (!taken) throw e;
      const accepted = await confirm({
        title: "That name is in use",
        description: `Another file is called "${taken.name}". It stays as it is. Restore this one as "${taken.suggestion}" instead?`,
        confirmText: `Restore as ${taken.suggestion}`,
      });
      if (accepted) await kind.restore(id, true);
    }
  };

  const handleRestore = async (entry: OriginalEntry) => {
    const { id } = entry;
    if (
      id === null ||
      !(await confirm({
        title: "Restore original?",
        description: entry.replaced
          ? `Put "${entry.filename}" back, removing the file made from it. A file changed since is left alone.`
          : `Put "${entry.filename}" back where it was.`,
        confirmText: "Restore",
      }))
    )
      return;
    setPathBusy(entry.path, true);
    try {
      await restoreOne(id);
    } catch (e) {
      toast.error(errorDetail(e, "Could not restore the original"));
    } finally {
      onRefresh();
      setPathBusy(entry.path, false);
    }
  };

  const reportFailures = (failed: { id: number; name: string; error: string }[]) => {
    if (failed.length === 0) return;
    const were = failed.length === 1 ? "was" : "were";
    toastFailureList(
      `${describeSelection(failed.length, "backup")} ${were} not restored`,
      failed.map((f) => ({ path: f.name, error: f.error })),
      (name) => name,
    );
  };

  const handleRestoreAll = async () => {
    if (
      !(await confirm({
        title: "Restore all originals?",
        description: `Restore all ${restorable.length} originals for "${libraryName}"? Files made from them are removed. A file with several backups gets its oldest one back.`,
        confirmText: "Restore all",
      }))
    )
      return;
    setRestoringAll(true);
    try {
      const { failed, taken } = await kind.restoreBatch(restorable, false);
      reportFailures(failed);
      if (
        taken.length > 0 &&
        (await confirm({
          title: "Some names are in use",
          description: `${describeSelection(taken.length, "file")} could not go back under ${taken.length === 1 ? "its own name" : "their own names"}: ${taken.map((t) => t.name).join(", ")}. The files there stay as they are. Restore with numbered names instead?`,
          confirmText: "Restore with numbers",
        }))
      ) {
        const second = await kind.restoreBatch(
          taken.map((t) => t.id),
          true,
        );
        reportFailures(second.failed);
      }
    } catch (e) {
      toast.error(errorDetail(e, "Could not restore the originals"));
    } finally {
      // Some may have been restored before a failure.
      onRefresh();
      setRestoringAll(false);
    }
  };

  const handleDeleteAll = async () => {
    if (
      !(await confirm({
        title: "Delete all originals?",
        description: `Delete all ${describeSelection(
          entries.length,
          "original",
          entries.reduce((sum, e) => sum + e.original_size, 0),
        )} for "${libraryName}"? This cannot be undone.`,
        confirmText: "Delete all",
        destructive: true,
      }))
    )
      return;
    setDeletingAll(true);
    try {
      await kind.deleteLibraryOriginals(libraryId);
    } catch (e) {
      toast.error(errorDetail(e, "Could not delete the originals"));
    } finally {
      // Some may have gone before a failure, so list again either way.
      onRefresh();
      setDeletingAll(false);
    }
  };

  return (
    <Card className="@container">
      <div
        className="flex items-center justify-between px-4 md:px-5 py-3.5 cursor-pointer select-none @max-xl:flex-wrap @max-xl:gap-y-2"
        onClick={() => setOpen((v) => !v)}
      >
        {/* Its click reaches the header's handler; this is the keyboard's way to it. */}
        <button
          type="button"
          aria-expanded={open}
          className="flex items-center gap-3 min-w-0 text-left @max-xl:w-full"
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          {/* Narrow, the counts go under the library's name. */}
          <span className="flex min-w-0 flex-col gap-0.5 @xl:flex-row @xl:items-center @xl:gap-3">
            <span className="text-sm font-medium truncate">{libraryName}</span>
            <span className="flex flex-wrap gap-x-1 @xl:contents">
              <span className="text-xs text-muted-foreground shrink-0">
                {entries.length} {entries.length === 1 ? "backup" : "backups"} ·{" "}
                {formatSize(totalOrigSize)}
              </span>
              {totalSavings > 0 && (
                <span className="text-xs text-primary shrink-0">
                  · {formatSize(totalSavings)} saved
                </span>
              )}
            </span>
          </span>
        </button>
        <div
          className="flex items-center gap-1 shrink-0 ml-4 @max-xl:ml-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="sm"
            variant="ghost"
            className="text-xs text-muted-foreground hover:text-foreground pointer-coarse:h-11"
            disabled={restoringAll || deletingAll || restorable.length === 0}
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
              getKey={(entry) => entry.path}
              itemHeight={52}
              renderItem={(entry, i) => {
                const busy = busyPaths.has(entry.path);
                const restoreable = entry.id !== null && !entry.missing;
                const note =
                  entry.id === null
                    ? "No record of where this came from"
                    : entry.missing
                      ? "Backup file missing"
                      : entry.replaced && entry.current_path === null
                        ? "The file made from it has moved"
                        : null;
                return (
                  <RowContextMenu
                    actions={buildRowActions({
                      path: entry.path,
                      extra: [
                        ...(restoreable
                          ? [
                              {
                                label: "Restore original",
                                icon: RotateCcw,
                                onSelect: () => void handleRestore(entry),
                              },
                            ]
                          : []),
                        {
                          label: "Delete original",
                          icon: Trash2,
                          onSelect: () => void handleDelete(entry),
                          destructive: true,
                          separatorBefore: true,
                        },
                      ],
                    })}
                  >
                    <div
                      className={cn(
                        "flex items-center gap-4 px-4 md:px-5 py-3",
                        i > 0 && "border-t border-border",
                      )}
                    >
                      {kind.thumbnailUrl && (
                        <Thumbnail
                          src={
                            entry.id !== null && !entry.missing ? kind.thumbnailUrl(entry.id) : null
                          }
                        />
                      )}

                      <div className="flex min-w-0 flex-1 flex-col gap-1 @xl:contents">
                        <div className="min-w-0 @xl:flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <TapHint content={entry.original_path ?? entry.path}>
                              <p
                                className="text-sm truncate"
                                title={entry.original_path ?? entry.path}
                              >
                                {entry.filename}
                              </p>
                            </TapHint>
                            {entry.live && <LiveBadge className="shrink-0" />}
                          </div>
                          {note && (
                            <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="h-3 w-3" /> {note}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 @xl:contents">
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground shrink-0 tabular-nums">
                            <span className="font-mono">{formatSize(entry.original_size)}</span>
                            {entry.current_size !== null && (
                              <>
                                <ArrowRight className="h-3 w-3" />
                                <span className="font-mono">{formatSize(entry.current_size)}</span>
                              </>
                            )}
                          </div>

                          <SavingsBadge bytes={entry.savings_bytes} />
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Tip label="Restore original">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground pointer-coarse:size-11"
                            aria-label="Restore original"
                            disabled={busy || !restoreable}
                            onClick={() => handleRestore(entry)}
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tip>
                        <Tip label="Delete original (frees disk space)">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive pointer-coarse:size-11"
                            aria-label="Delete original"
                            disabled={busy}
                            onClick={() => handleDelete(entry)}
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
                  </RowContextMenu>
                );
              }}
            />
          </div>
        </CardContent>
      )}
    </Card>
  );
}

export function OriginalsPage({ kind }: { kind: OriginalsKind }) {
  const {
    data: summary = null,
    isLoading: loading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: kind.listKey(),
    queryFn: () => kind.list(),
    refetchOnMount: "always",
  });
  const load = () => {
    void refetch();
  };

  const byLibrary = summary
    ? Object.values(
        summary.entries.reduce<
          Record<number, { id: number; name: string; entries: OriginalEntry[] }>
        >((acc, e) => {
          if (!acc[e.library_id])
            acc[e.library_id] = { id: e.library_id, name: e.library_name, entries: [] };
          acc[e.library_id]!.entries.push(e);
          return acc;
        }, {}),
      )
    : [];

  const hasEntries = (summary?.entries.length ?? 0) > 0;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageTitle>{kind.title}</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">{kind.subtitle}</p>
        </div>
        <IconButton
          label="Refresh"
          onClick={load}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <Loader2 className={`h-4 w-4 ${isFetching ? "animate-spin" : "opacity-0"}`} />
        </IconButton>
      </div>

      {summary && hasEntries && (
        <StatPanel
          stats={[
            { label: "Backups", value: `${summary.entries.length}` },
            { label: "Backup storage", value: formatSize(summary.total_original_bytes) },
            // Nothing replaced means nothing to compare, so no card rather than "0 B".
            ...(summary.total_savings_bytes === 0
              ? []
              : [
                  {
                    label: summary.total_savings_bytes > 0 ? "Space saved" : "Extra space used",
                    value: formatSize(Math.abs(summary.total_savings_bytes)),
                    accent: summary.total_savings_bytes > 0,
                  },
                ]),
          ]}
        />
      )}

      {loading && !summary ? (
        <ListSkeleton rows={5} />
      ) : error && !summary ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : !hasEntries ? (
        <EmptyState
          icon={Archive}
          title="No originals"
          description="Original files will appear here after modification. They're kept as backups until you delete them."
        />
      ) : (
        <div className="space-y-3">
          {byLibrary.map((group) => (
            <LibraryGroup
              key={group.id}
              kind={kind}
              libraryId={group.id}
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
