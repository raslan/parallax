import type { SortDir } from "@/components/FileSelectGrid";
import { SortDirButton } from "@/components/SortDir";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * The toolbar over a Cleanup page's matches: how many there are, Select all, the sort and, as
 * `children`, whatever switches the view.
 *
 * In a narrow column it is two lines on the same edges: the count against Select all, then the
 * sort stretching across with the view controls after it.
 */
export function MatchToolbar({
  count,
  allSelected,
  onToggleAll,
  sortBy,
  onSortByChange,
  sortOptions,
  sortDir,
  onToggleSortDir,
  children,
}: {
  count: number;
  allSelected: boolean;
  onToggleAll: () => void;
  sortBy: string;
  onSortByChange: (v: string) => void;
  sortOptions: readonly { value: string; label: string }[];
  sortDir: SortDir;
  onToggleSortDir: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="@container shrink-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="mr-auto text-sm text-muted-foreground">
          <span className="font-mono font-semibold tabular-nums text-foreground">{count}</span> file
          {count !== 1 ? "s" : ""} match
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
          <Checkbox checked={allSelected} onCheckedChange={onToggleAll} />
          Select all
        </label>
        <div className="flex flex-wrap items-center gap-3 @max-xl:w-full">
          <Select value={sortBy} onValueChange={onSortByChange}>
            {/* Takes nearly all the spare width, so what shares its line keeps its own size. */}
            <SelectTrigger className="h-8 w-36 @max-xl:grow-[999]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sortOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SortDirButton dir={sortDir} onToggle={onToggleSortDir} />
          {children}
        </div>
      </div>
    </div>
  );
}
