import { useMemo } from "react";
import { useScanMissing } from "@/hooks/useScanMissing";
import { useShellImageFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { searchByName } from "@/lib/fileRows";
import { imageFields } from "@/lib/imageFields";
import { countUnmeasured, scopeLabel } from "@/lib/unmeasured";
import type { HeavyField } from "@/types/catalogue";

const NO_HEAVY: HeavyField[] = [];

/**
 * What the image pages on the browse shell share: the open folder's files, the image filters and
 * name box applied to them, and the scan bar for a filter that needs a scan.
 */
export function useImageBrowse(heavy: HeavyField[] = NO_HEAVY) {
  const { builder, search, setSearch } = useShellPlace("image", imageFields);
  const { clauses, fieldsByKey, evaluate } = builder;

  // Detections are fetched only while a filter reads them.
  const filtersDetections = clauses.some((c) => fieldsByKey[c.fieldKey]?.needs === "detections");
  const fetched = useMemo<HeavyField[]>(
    () => (filtersDetections ? [...heavy, "detections"] : heavy),
    [heavy, filtersDetections],
  );
  const { shell, browse, view, files, libraryId, heavyQ } = useShellImageFiles(fetched);
  const loaded = files !== undefined && (fetched.length === 0 || heavyQ.data !== undefined);
  /** The files in view, unsorted; undefined while they load. */
  const matching = useMemo(() => {
    if (!files || !loaded) return undefined;
    return searchByName(
      files.filter((f) => evaluate(f)),
      search,
    );
  }, [files, loaded, evaluate, search]);

  const detect = useScanMissing(
    "image-detections",
    shell.current?.libraries,
    browse.folder,
    browse.scope,
  );

  return {
    shell,
    browse,
    view,
    files,
    matching,
    libraryId,
    builder,
    search,
    setSearch,
    error:
      fetched.length > 0 && heavyQ.error
        ? { error: heavyQ.error, retry: () => void heavyQ.refetch() }
        : null,
    /** Props for `ScanMissingBar`; null when no added filter needs a scan. */
    scanBar:
      view && filtersDetections
        ? {
            count: countUnmeasured(view.files, "detections"),
            what: "content detections",
            where: scopeLabel(browse.scope, browse.folder),
            running: detect.running,
            onScan: detect.scan,
          }
        : null,
  };
}
