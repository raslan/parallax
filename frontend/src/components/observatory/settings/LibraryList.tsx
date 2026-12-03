import { DatabaseZap, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRelative, parseServerDate } from "@/lib/format";
import type { ObsRoot } from "@/types/observatory";

function scanText(r: ObsRoot) {
  if (r.scanActive) return "scanning now";
  if (r.lastScanStatus === "unavailable") return "folder not reachable";
  if (r.lastScanAt) return `scanned ${formatRelative(parseServerDate(r.lastScanAt))}`;
  return "not scanned yet";
}

/** The live libraries as a list: path, file count, last scan, and what can be done to each. */
export function LibraryList({
  roots,
  currentId,
  busy,
  onMakeCurrent,
  onRescan,
  onRefresh,
  onRemove,
  onAdd,
  onRemoveAll,
}: {
  roots: ObsRoot[];
  currentId: number | null;
  busy: boolean;
  onMakeCurrent: (id: number) => void;
  onRescan: (id: number) => void;
  /** Re-read every file's dates and details in place (favorites and names stay). */
  onRefresh: (id: number) => void;
  onRemove: (library: ObsRoot) => void;
  onAdd: () => void;
  /** Shown only with two or more libraries. */
  onRemoveAll: () => void;
}) {
  return (
    <section aria-labelledby="ob-libraries-title" className="space-y-3">
      <h2 id="ob-libraries-title" className="text-lg font-semibold">
        Libraries
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {roots.map((r) => {
          const current = r.id === currentId;
          return (
            <li key={r.id} className="space-y-2 p-3">
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">
                  {r.name}
                  {current && <span className="ml-2 text-xs text-muted-foreground">· current</span>}
                </p>
                <p className="break-all text-xs text-muted-foreground">
                  {r.path} · {r.fileCount.toLocaleString()} {r.fileCount === 1 ? "file" : "files"} ·{" "}
                  {scanText(r)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!current && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="pointer-coarse:h-11"
                    onClick={() => onMakeCurrent(r.id)}
                  >
                    Make current <span className="sr-only">{r.name}</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:h-11"
                  onClick={() => onRescan(r.id)}
                  disabled={busy || r.scanActive}
                >
                  {r.scanActive ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                  )}
                  Rescan <span className="sr-only">{r.name}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:h-11"
                  onClick={() => onRefresh(r.id)}
                  disabled={busy || r.scanActive}
                  title="Re-read dates and other details for every file. Keeps favorites and names."
                >
                  <DatabaseZap className="mr-1.5 size-3.5" aria-hidden />
                  Refresh data <span className="sr-only">{r.name}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:h-11"
                  onClick={() => onRemove(r)}
                  disabled={busy}
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                  Remove… <span className="sr-only">{r.name}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onAdd}>
          <Plus className="mr-1.5 size-4" aria-hidden />
          Add library
        </Button>
        {roots.length >= 2 && (
          <Button variant="ghost" onClick={onRemoveAll} disabled={busy}>
            Remove all…
          </Button>
        )}
      </div>
    </section>
  );
}
