import { useMemo } from "react";
import { folderView } from "@/lib/observatoryCatalogue";
import type { ObsFolderOptions } from "@/types/observatory";
import { useCoverColors } from "./useCoverColors";
import { asView, useObservatoryLibrary } from "./useObservatoryLibrary";

/** One folder of an Observatory library: its crumbs, subfolders and entries. Idle while `rootId` is null. */
export function useObservatoryFolder(path: string, opts: ObsFolderOptions, rootId: number | null) {
  const lib = useObservatoryLibrary(rootId);
  const { kind, sort, dir, favoritesFirst } = opts;
  const view = useMemo(
    () =>
      lib.library ? folderView(lib.library, path, { kind, sort, dir, favoritesFirst }) : undefined,
    [lib.library, path, kind, sort, dir, favoritesFirst],
  );
  const [open] = useCoverColors(view ? [view.folder] : [], rootId);
  const shown = useMemo(() => (view && open ? { ...view, folder: open } : undefined), [view, open]);
  const gone = lib.library !== null && lib.userData !== undefined && view === null;
  return asView(lib, shown, gone ? "Folder not found" : undefined);
}
