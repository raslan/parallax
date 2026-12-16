import { BarChart3, Pencil, RefreshCw, ScanSearch, Trash2 } from "lucide-react";
import { RelativeTime } from "@/components/RelativeTime";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MEDIA_KINDS } from "@/lib/libraryKinds";
import type { CatalogueKind } from "@/types/catalogue";

export interface KindSummary {
  kind: CatalogueKind;
  count: number;
  scannedAt: string | null;
}

/** One added folder: what it holds per type, and Refresh, Rescan, what is computed, Edit, Remove. */
export function FolderCard({
  name,
  path,
  summaries,
  scanning,
  onRefresh,
  onRescan,
  onEdit,
  onCoverage,
  onRemove,
}: {
  name: string;
  path: string;
  summaries: KindSummary[];
  scanning: boolean;
  onRefresh: () => void;
  onRescan: () => void;
  onEdit: () => void;
  onCoverage: () => void;
  onRemove: () => void;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{name}</p>
            <p className="truncate font-mono text-xs text-muted-foreground" title={path}>
              {path}
            </p>
          </div>
          <div className="flex flex-wrap gap-1 max-md:w-full max-md:justify-between max-md:gap-0 md:shrink-0 pointer-coarse:*:h-11 pointer-coarse:*:min-w-11">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 max-md:w-auto max-md:px-2 max-md:text-xs"
              title="Refresh: look for new, changed and removed files"
              aria-label={`Refresh ${name}`}
              disabled={scanning}
              onClick={onRefresh}
            >
              <RefreshCw className={`h-4 w-4 ${scanning ? "animate-spin" : ""}`} />
              <span className="md:hidden">Refresh</span>
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 max-md:w-auto max-md:px-2 max-md:text-xs"
              title="Rescan: read every file again, slower"
              aria-label={`Rescan ${name}`}
              disabled={scanning}
              onClick={onRescan}
            >
              <ScanSearch className="h-4 w-4" />
              <span className="md:hidden">Rescan</span>
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              title="What is computed"
              aria-label={`What is computed in ${name}`}
              onClick={onCoverage}
            >
              <BarChart3 className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              title="Edit"
              aria-label={`Edit ${name}`}
              onClick={onEdit}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-destructive hover:text-destructive"
              title="Remove"
              aria-label={`Remove ${name}`}
              onClick={onRemove}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {summaries.map((s) => (
            <li key={s.kind}>
              <span className="font-medium text-foreground">
                {MEDIA_KINDS.find((k) => k.kind === s.kind)?.label}
              </span>{" "}
              <span className="font-mono">{s.count.toLocaleString()}</span>{" "}
              {s.count === 1 ? "file" : "files"}
              {" · "}
              {s.scannedAt ? (
                <>
                  scanned <RelativeTime iso={s.scannedAt} />
                </>
              ) : (
                "not scanned yet"
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
