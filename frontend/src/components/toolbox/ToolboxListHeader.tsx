import { ColHeader, FileListHeader } from "@/components/FileSelectGrid";
import type { ListSort } from "@/components/files/FileList";
import type { FileSort } from "@/lib/fileSort";

/** The Toolbox pages' list columns. `trimming` leaves room over the lengths before and after. */
export function ToolboxListHeader({ sort, trimming }: { sort: ListSort; trimming: boolean }) {
  const { sortKey, sortDir, toggleSort: onSort } = sort;
  const sortHeader = (label: string, key: FileSort, className: string) => (
    <ColHeader
      label={label}
      sortKey={key}
      current={sortKey}
      dir={sortDir}
      onSort={onSort}
      className={className}
    />
  );
  return (
    <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
      {sortHeader("Filename", "name", "flex-1")}
      {sortHeader("Codec", "codec", "w-14 justify-end shrink-0")}
      {sortHeader("Duration", "duration", "w-14 justify-end shrink-0")}
      {sortHeader("Size", "size", "w-16 justify-end shrink-0")}
      {trimming && <span className="w-43 shrink-0" />}
    </FileListHeader>
  );
}
