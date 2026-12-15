import { useState } from "react";
import { Check, ChevronRight, Folder } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { FolderNode } from "@/lib/coverage";
import { cn } from "@/lib/utils";

interface Visible {
  node: FolderNode;
  depth: number;
  open: boolean;
}

/** The rows to draw: closed folders hide their children, a search opens every folder it passes through. */
function visibleRows(
  root: FolderNode,
  open: Set<string>,
  search: string,
  onlyMissing: boolean,
): Visible[] {
  const term = search.trim().toLowerCase();
  const rows: Visible[] = [];
  // Whether the node or anything below it passes the filters, so a hit keeps its parents.
  const walk = (node: FolderNode, depth: number): boolean => {
    const own =
      (!term || node.path.toLowerCase().includes(term)) && (!onlyMissing || node.have < node.total);
    const at = rows.length;
    const isOpen = !!term || open.has(node.path);
    let below = false;
    for (const child of node.children) below = walk(child, depth + 1) || below;
    if (!own && !below) return false;
    rows.splice(at, 0, { node, depth, open: isOpen });
    if (!isOpen) rows.splice(at + 1, rows.length - at - 1);
    return true;
  };
  for (const child of root.children) walk(child, 0);
  return rows;
}

/**
 * The folders of a library as an indented list: open or close them, tick the ones to work on, and see
 * at a glance how much of each is computed. A ticked folder takes everything below it along.
 */
export function MeasureTree({
  root,
  selected,
  search,
  onlyMissing,
  onToggle,
}: {
  root: FolderNode;
  selected: Set<string>;
  search: string;
  onlyMissing: boolean;
  onToggle: (path: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const rows = visibleRows(root, open, search, onlyMissing);
  const flip = (path: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  if (rows.length === 0) {
    return (
      <p className="px-3 py-6 text-center text-sm text-muted-foreground">No folder matches.</p>
    );
  }
  return (
    <>
      <div className="flex gap-1 px-3 pb-1 text-xs text-muted-foreground" aria-hidden>
        <span className="grow">Folder</span>
        <span className="w-14 text-right">Files</span>
        <span className="w-32 text-right">Computed</span>
      </div>
      <ul className="divide-y divide-border/60">
        {rows.map(({ node, depth, open: isOpen }) => {
          const within = [...selected].some((s) => node.path.startsWith(`${s}/`));
          const missing = node.total - node.have;
          return (
            <li
              key={node.path}
              className="flex items-center gap-1 py-1 pr-3 pointer-coarse:py-2"
              style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
            >
              {node.children.length > 0 ? (
                <button
                  type="button"
                  className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent pointer-coarse:size-9"
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Close" : "Open"} ${node.name}`}
                  onClick={() => flip(node.path)}
                >
                  <ChevronRight
                    className={cn("size-4 transition-transform", isOpen && "rotate-90")}
                  />
                </button>
              ) : (
                <span className="size-6 shrink-0 pointer-coarse:size-9" aria-hidden />
              )}
              <label className="flex min-w-0 grow cursor-pointer items-center gap-2 py-1 text-sm">
                <Checkbox
                  checked={within || selected.has(node.path)}
                  disabled={within}
                  onCheckedChange={() => onToggle(node.path)}
                  aria-label={node.path}
                />
                <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate" title={node.path}>
                  {node.name}
                </span>
              </label>
              <span className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground">
                {node.files.toLocaleString()}
              </span>
              <span
                className="flex w-32 shrink-0 items-center justify-end gap-2 text-xs text-muted-foreground"
                title={`${node.have.toLocaleString()} of ${node.total.toLocaleString()} computed`}
              >
                {node.total === 0 ? null : missing === 0 ? (
                  <>
                    <Check className="size-3.5 text-primary" aria-hidden />
                    done
                  </>
                ) : (
                  <>
                    <span className="h-1.5 w-8 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className="block h-full bg-primary"
                        style={{ width: `${(node.have / node.total) * 100}%` }}
                      />
                    </span>
                    <span className="font-mono">{missing.toLocaleString()} left</span>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
