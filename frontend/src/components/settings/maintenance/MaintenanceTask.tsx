import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { QueryError } from "@/components/QueryError";
import { describeSelection, formatSize } from "@/lib/format";

export interface TaskRow {
  key: string;
  title: string;
  detail: string;
  size: number;
  badge?: string;
}

/**
 * One maintenance task: a Find button that lists what the task would remove, a tick per row, and a
 * delete for the ticked ones. Nothing is deleted without the page confirming it first.
 */
export function MaintenanceTask({
  title,
  description,
  noun,
  rows,
  searched,
  finding,
  error,
  onFind,
  ticked,
  onTick,
  onTickAll,
  deleting,
  onDelete,
  emptyText,
  children,
}: {
  title: string;
  description: ReactNode;
  noun: string;
  /** Null until Find has run. */
  rows: TaskRow[] | null;
  searched: boolean;
  finding: boolean;
  error: Error | null;
  onFind: () => void;
  ticked: ReadonlySet<string>;
  onTick: (key: string, on: boolean) => void;
  onTickAll: (on: boolean) => void;
  deleting: boolean;
  onDelete: () => void;
  emptyText: string;
  children?: ReactNode;
}) {
  const list = rows ?? [];
  const chosen = list.filter((r) => ticked.has(r.key));
  const chosenBytes = chosen.reduce((n, r) => n + r.size, 0);
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h3 className="font-medium">{title}</h3>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onFind}
            disabled={finding || deleting}
            className="pointer-coarse:h-11"
          >
            {finding && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {searched ? "Find again" : "Find"}
          </Button>
        </div>
        {error && <QueryError error={error} onRetry={onFind} />}
        {children}
        {searched && !finding && !error && list.length === 0 && (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        )}
        {list.length > 0 && (
          <div className="space-y-2">
            <label className="flex cursor-pointer select-none items-center gap-2 text-sm">
              <Checkbox
                checked={chosen.length === list.length}
                onCheckedChange={(c) => onTickAll(c === true)}
                aria-label={`Select every ${noun}`}
              />
              {list.length} found
            </label>
            <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
              {list.map((r) => (
                <li key={r.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Checkbox
                    checked={ticked.has(r.key)}
                    onCheckedChange={(c) => onTick(r.key, c === true)}
                    aria-label={`Select ${r.title}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {r.title}
                      {r.badge && (
                        <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-normal text-amber-400">
                          {r.badge}
                        </span>
                      )}
                    </p>
                    <p
                      className="truncate font-mono text-xs text-muted-foreground"
                      title={r.detail}
                    >
                      {r.detail}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {formatSize(r.size)}
                  </span>
                </li>
              ))}
            </ul>
            <Button
              variant="destructive"
              size="sm"
              disabled={chosen.length === 0 || deleting}
              onClick={onDelete}
              className="pointer-coarse:h-11"
            >
              {deleting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Delete {chosen.length > 0 ? describeSelection(chosen.length, noun, chosenBytes) : ""}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
