import type { CSSProperties } from "react";
import { ChevronRight, Folder, FolderOpen, Loader2 } from "lucide-react";
import { highlight, type FolderRowData } from "@/lib/folderTree";
import { cn } from "@/lib/utils";

/** One folder of a `FolderPicker`. The tree around it takes the focus, keys and clicks. */
export function FolderRow({
  id,
  index,
  row,
  name,
  parent,
  query,
  selected,
  active,
  loading,
  reason,
  error,
}: {
  id: string;
  /** Its place in the tree's rows. */
  index: number;
  row: FolderRowData;
  name: string;
  /** Where a search result is; a row of the tree has none. */
  parent?: string;
  /** What to mark in the name. */
  query?: string;
  selected: boolean;
  /** The row the keyboard is on. */
  active: boolean;
  loading: boolean;
  /** Why it cannot be picked. */
  reason?: string;
  error?: string;
}) {
  const Icon = row.open && !row.leaf ? FolderOpen : Folder;
  const note = error ?? reason;
  return (
    <div
      id={id}
      role="treeitem"
      data-row={index}
      aria-label={name}
      aria-level={row.depth + 1}
      aria-posinset={row.place}
      aria-setsize={row.count}
      aria-selected={selected}
      aria-expanded={row.leaf ? undefined : row.open}
      aria-disabled={reason ? true : undefined}
      aria-describedby={note ? `${id}-note` : undefined}
      style={{ "--depth": row.depth } as CSSProperties}
      className={cn(
        "flex min-h-8 cursor-pointer items-center gap-1 rounded-sm py-1 pr-2 text-sm outline-hidden pointer-coarse:min-h-11 pointer-coarse:py-0",
        "pl-[calc(min(var(--depth),12)*1rem+0.25rem)] max-md:pl-[calc(min(var(--depth),4)*1rem+0.25rem)]",
        "hover:bg-accent/40",
        selected && "bg-primary/15 hover:bg-primary/20",
        active && "group-focus/tree:ring-1 group-focus/tree:ring-ring group-focus/tree:ring-inset",
      )}
    >
      {parent === undefined && (
        <span
          data-testid="folder-toggle"
          aria-hidden
          data-folder-toggle={row.leaf ? undefined : true}
          className="flex h-6 w-6 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground pointer-coarse:h-11 pointer-coarse:w-11"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            !row.leaf && (
              <ChevronRight
                className={cn("h-3.5 w-3.5 transition-transform", row.open && "rotate-90")}
              />
            )
          )}
        </span>
      )}
      <Icon className={cn("h-4 w-4 shrink-0 text-primary/80", reason && "text-muted-foreground")} />
      <span className="ml-1 min-w-0 flex-1">
        <span className={cn("block truncate", reason && "text-muted-foreground")} title={name}>
          {query
            ? highlight(name, query).map((part, i) =>
                part.hit ? (
                  <mark key={i} className="rounded-xs bg-primary/25 text-foreground">
                    {part.text}
                  </mark>
                ) : (
                  part.text
                ),
              )
            : name}
        </span>
        {parent !== undefined && (
          <span className="block text-xs text-muted-foreground wrap-anywhere">{parent}</span>
        )}
        {note && (
          <span
            id={`${id}-note`}
            className={cn("block text-xs", error ? "text-destructive" : "text-muted-foreground")}
          >
            {note}
          </span>
        )}
      </span>
    </div>
  );
}
