import { useMemo } from "react";
import { useOrganizeFilters } from "@/hooks/useOrganizeFilters";
import { useOrganizeSelection } from "@/hooks/useOrganizeSelection";
import { organizeFields } from "@/lib/organizeSearch";
import type { FileSortKey } from "@/lib/organizeSort";
import type { SortDir } from "@/components/FileSelectGrid";
import type { FileDetails, OrganizeFile } from "@/types/organize";

// Every file here is a video (no Type filter); tags are read from Organize's folder only.
const FIELDS = organizeFields.filter((f) => f.key !== "kind" && !f.key.startsWith("tag_"));

/**
 * The open folder's videos with 2+ audio tracks (known once details arrive), filtered, sorted
 * and selectable. `hidden` counts the rest; a null detail means the video could not be read.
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
  const trackCounts = fileList.map((f) => {
    const d = details[f.path];
    return d && (d.audio_tracks?.length ?? 0);
  });
  const hidden = {
    single: trackCounts.filter((n) => n === 1).length,
    trackless: trackCounts.filter((n) => n === 0).length,
    unreadable: trackCounts.filter((n) => n === null).length,
  };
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
  // Filters outlive a folder change, so their card stays wherever one could be hiding rows.
  const hasClauses = filters.clauses.length > 0;
  const showFilters = multi.length > 0 || hasClauses;
  const filtered = multi.length > 0 && hasClauses;
  return { multi, hidden, showFilters, filtered, registry: FIELDS, filters, selection };
}
