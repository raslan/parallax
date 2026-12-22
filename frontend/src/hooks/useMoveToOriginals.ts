import { useRef, useState } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { getErrorMessage } from "@/lib/api/client";
import { favoriteWarning } from "@/lib/favoriteWarning";
import { describeSelection, sumSizeOf } from "@/lib/format";

/** Takes moved rows off the screen; the refetch afterwards only confirms it. */
type Drop = (ids: ReadonlySet<number>) => void;

/** The video and audio routes take one library at a time. */
export async function movePerLibrary(
  items: { id: number; library_id: number }[],
  picked: ReadonlySet<number>,
  move: (libraryId: number, ids: number[]) => Promise<unknown>,
  drop: Drop,
) {
  const byLibrary = new Map<number, number[]>();
  for (const f of items) {
    if (picked.has(f.id))
      byLibrary.set(f.library_id, [...(byLibrary.get(f.library_id) ?? []), f.id]);
  }
  for (const [libraryId, ids] of byLibrary) {
    await move(libraryId, ids);
    drop(new Set(ids));
  }
}

/** Moves files to their library's `_originals/` after one confirmation. */
export function useMoveToOriginals(
  items: { id: number; size: number; path: string }[],
  {
    kind,
    noun,
    move,
    refresh,
    note,
  }: {
    kind: "video" | "audio" | "image";
    noun: string;
    move: (picked: ReadonlySet<number>, drop: Drop) => Promise<unknown>;
    refresh: QueryKey[];
    note?: (picked: ReadonlySet<number>) => string | null;
  },
) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [deleting, setDeleting] = useState(false);

  const busy = useRef(false);

  /** True once the files are gone, so a page can clear its picks. */
  async function deleteFiles(picked: ReadonlySet<number>): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    try {
      return await confirmAndMove(picked);
    } finally {
      busy.current = false;
    }
  }

  async function confirmAndMove(picked: ReadonlySet<number>): Promise<boolean> {
    // An unlisted pick has no path to check for a favorite, so it is not moved.
    const listed = items.filter((i) => picked.has(i.id));
    if (listed.length === 0) return false;
    const ids = new Set(listed.map((i) => i.id));
    let warning: string | null;
    try {
      warning = await favoriteWarning(listed.map((i) => i.path));
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not check Observatory favorites"));
      return false;
    }
    const ask = `Move ${describeSelection(ids.size, noun, sumSizeOf(items, ids))} to _originals/ and remove from library?`;
    const ok = await confirm({
      title: "Move to originals?",
      description: [ask, note?.(ids), warning].filter(Boolean).join(" "),
      confirmText: "Move",
      destructive: true,
    });
    if (!ok) return false;
    setDeleting(true);
    try {
      await move(ids, (gone) => {
        queryClient.setQueriesData<{ id: number; kind: string }[]>(
          { queryKey: ["catalogue"] },
          (rows) => rows?.filter((r) => !(r.kind === kind && gone.has(r.id))),
        );
      });
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e, "Delete failed"));
      return false;
    } finally {
      setDeleting(false);
      for (const queryKey of [["catalogue"], ...refresh]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }
  }

  return { deleting, deleteFiles };
}
