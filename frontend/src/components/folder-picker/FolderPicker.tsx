import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { CornerLeftUp } from "lucide-react";
import { FolderRow } from "@/components/folder-picker/FolderRow";
import { FolderSearch } from "@/components/folder-picker/FolderSearch";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useFolderTree } from "@/hooks/useFolderTree";
import { isEnter } from "@/lib/enterKey";
import { folderPathText, parentOf, type FolderMap } from "@/lib/folderTree";
import { cn } from "@/lib/utils";

interface FolderPickerProps {
  /** Names the tree for screen readers. */
  label: string;
  top: string;
  topName: string;
  folders: FolderMap;
  /** What a search covers; undefined until there is a list. */
  all: readonly string[] | undefined;
  value: string | null;
  /** Where the tree opens while nothing is chosen. */
  start?: string;
  onChange: (path: string) => void;
  /** An open folder is missing from `folders`. */
  onOpen?: (path: string) => void;
  /** A search was typed. */
  onSearch?: () => void;
  /** Takes text starting with "/" as a path to go to. */
  onPath?: (path: string) => void;
  /** Shows the "Up one level" row. */
  onUp?: () => void;
  /** Why a folder cannot be picked. */
  blocked?: (path: string) => string | undefined;
  /** The name to show for a folder, where the real one is hidden. */
  nameOf?: (path: string, name: string) => string;
  errors?: ReadonlyMap<string, string>;
  /** The list for search is still arriving. */
  looking?: boolean;
  notice?: string;
  disabled?: boolean;
}

function SearchStatus({
  count,
  found,
  looking,
}: {
  count: number | undefined;
  found: number;
  looking: boolean;
}) {
  if (!looking && (found > 0 || count === undefined)) return null;
  return (
    <p className="text-xs text-muted-foreground" role="status">
      {looking
        ? `Still looking… ${(count ?? 0).toLocaleString()} folders so far`
        : "No folders match"}
    </p>
  );
}

/** A tree of folders to pick one from, with a search over all of them. */
export function FolderPicker({
  label,
  top,
  topName,
  folders,
  all,
  value,
  start,
  onChange,
  onOpen,
  onSearch,
  onPath,
  onUp,
  blocked,
  nameOf,
  errors,
  looking = false,
  notice,
  disabled = false,
}: FolderPickerProps) {
  const id = useId();
  const treeRef = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const t = useFolderTree({ top, folders, all, value, start, onOpen, paths: onPath !== undefined });

  const { rows, at, searching } = t;
  const current = rows[at];

  const nameFor = (path: string, name: string) =>
    path === top ? topName : (nameOf?.(path, name) ?? name);
  const pathText = (path: string) => folderPathText(top, topName, path, nameFor);

  const pick = (path: string) => {
    if (disabled) return;
    t.setActive(path);
    if (!searching) t.setFolderOpen(path, true);
    if (!blocked?.(path)) onChange(path);
  };

  const onTreeClick = ({ target }: MouseEvent) => {
    if (!(target instanceof Element)) return;
    const row = rows[Number(target.closest<HTMLElement>("[data-row]")?.dataset.row)];
    if (!row) return;
    if (target.closest("[data-folder-toggle]")) {
      t.setActive(row.path);
      t.setFolderOpen(row.path, !row.open);
    } else pick(row.path);
  };

  const onTreeKey = (e: KeyboardEvent) => {
    if (disabled) return;
    if (current && (isEnter(e) || e.key === " ")) pick(current.path);
    else if (!t.moveKey(e.key)) return;
    e.preventDefault();
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <FolderSearch
        query={t.query}
        onQuery={t.setQuery}
        onSearch={onSearch}
        onPath={onPath}
        onEnterTree={() => {
          if (searching && rows[0]) t.setActive(rows[0].path);
          treeRef.current?.focus();
        }}
        disabled={disabled}
      />

      {searching && <SearchStatus count={all?.length} found={rows.length} looking={looking} />}
      {notice && <p className="text-xs text-destructive wrap-anywhere">{notice}</p>}

      <div className="overflow-hidden rounded-md border border-border">
        {onUp && !searching && (
          <button
            type="button"
            onClick={onUp}
            disabled={disabled}
            className="flex w-full items-center gap-2 border-b border-border px-3 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground pointer-coarse:min-h-11"
          >
            <CornerLeftUp className="h-3.5 w-3.5 shrink-0" />
            Up one level
          </button>
        )}
        {/* Off desktop the list takes what the screen has left after the rest of its dialog. */}
        <div
          ref={setScroller}
          className={cn(
            "h-64 overflow-y-auto max-md:h-[max(12rem,calc(var(--dialog-max-h,100dvh)-22rem))]",
            disabled && "opacity-50",
          )}
        >
          <div
            ref={treeRef}
            role="tree"
            tabIndex={0}
            aria-label={label}
            aria-disabled={disabled || undefined}
            aria-activedescendant={current ? `${id}-${at}` : undefined}
            onClick={onTreeClick}
            onKeyDown={onTreeKey}
            className="group/tree p-1 outline-hidden"
          >
            {scroller && (
              <VirtualizedGrid
                key={searching ? "found" : "tree"}
                mode="list"
                dynamicHeight
                items={rows}
                getKey={(r) => r.path}
                itemHeight={32}
                scrollElement={scroller}
                scrollToKey={current?.path === t.active ? t.active : null}
                scrollAlign="auto"
                renderItem={(r, i) => (
                  <FolderRow
                    id={`${id}-${i}`}
                    index={i}
                    row={r}
                    name={nameFor(r.path, r.name)}
                    parent={searching ? pathText(parentOf(top, r.path)) : undefined}
                    query={searching && !nameOf ? t.text : undefined}
                    selected={r.path === value}
                    active={i === at}
                    loading={r.open && !folders.has(r.path) && !errors?.has(r.path)}
                    reason={blocked?.(r.path)}
                    error={errors?.get(r.path)}
                  />
                )}
              />
            )}
          </div>
        </div>
      </div>

      <p className="min-h-4 text-xs text-muted-foreground wrap-anywhere" aria-live="polite">
        {value === null ? "No folder chosen" : pathText(value)}
      </p>
    </div>
  );
}
