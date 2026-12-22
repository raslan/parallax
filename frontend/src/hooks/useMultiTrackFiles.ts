import { useMemo } from "react";
import { useOrganizeFilters } from "@/hooks/useOrganizeFilters";
import { useOrganizeSelection } from "@/hooks/useOrganizeSelection";
import { organizeFields } from "@/lib/organizeSearch";
import type { FileSortKey } from "@/lib/organizeSort";
import type { SortDir } from "@/components/FileSelectGrid";
import type { FileDetails, OrganizeFile } from "@/types/organize";

// Tags are read from Organize's folder only, so this page offers no tag filter.
const FIELDS = organizeFields.filter((f) => !f.key.startsWith("tag_"));

/**
 * Audio Controls' files: the open folder's videos with two or more audio tracks (known once
 * their details arrive), Organize's filters and sort over them, and the selection.
 * `single` counts the videos hidden for having exactly one track.
 */
export function useMultiTrackFiles({
  currentPath,
  fileList,
  detailsProgress,
  sort,
}: {
  currentPath: string | null;
  fileList: OrganizeFile[];
  detailsProgress: {
    details: Record<string, FileDetails | null>;
    loaded: number;
    total: number;
  };
  sort: { sortKey: FileSortKey; sortDir: SortDir };
}) {
  const { details } = detailsProgress;
  const multi = useMemo(
    () => fileList.filter((f) => (details[f.path]?.audio_tracks?.length ?? 0) >= 2),
    [fileList, details],
  );
  const single = fileList.filter((f) => details[f.path]?.audio_tracks?.length === 1).length;
  const filters = useOrganizeFilters(
    multi,
    detailsProgress,
    sort,
    { folderPath: currentPath ?? "", wanted: false },
    FIELDS,
  );
  const selection = useOrganizeSelection({
    currentPath,
    visibleFiles: filters.visibleFiles,
    visiblePaths: filters.visiblePaths,
    filtered: filters.clauses.length > 0,
  });
  return { multi, single, registry: FIELDS, filters, selection };
}
