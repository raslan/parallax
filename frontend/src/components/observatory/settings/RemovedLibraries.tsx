import { Button } from "@/components/ui/button";
import type { ObsRemovedRoot } from "@/types/observatory";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Removed libraries and what was kept for each; Restore brings one back, Delete for good forgets it. */
export function RemovedLibraries({
  removed,
  busy,
  onRestore,
  onDelete,
}: {
  removed: ObsRemovedRoot[];
  busy: boolean;
  onRestore: (id: number) => void;
  onDelete: (library: ObsRemovedRoot) => void;
}) {
  if (removed.length === 0) return null;
  return (
    <section aria-labelledby="ob-removed-title" className="space-y-3">
      <div>
        <h2 id="ob-removed-title" className="text-lg font-semibold">
          Removed libraries
        </h2>
        <p className="text-sm text-muted-foreground">
          Kept: your favorites and folder names. Add the same folder again, or restore it here, and
          they come back.
        </p>
      </div>
      <ul className="divide-y divide-dashed divide-border rounded-lg border border-dashed border-border">
        {removed.map((r) => (
          <li key={r.id} className="space-y-2 p-3">
            <div className="min-w-0">
              <p className="font-medium wrap-anywhere">{r.name}</p>
              <p className="break-all text-xs text-muted-foreground">
                {r.path} · {plural(r.favorites, "favorite", "favorites")} ·{" "}
                {plural(r.names, "folder name", "folder names")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="pointer-coarse:h-11"
                onClick={() => onRestore(r.id)}
                disabled={busy}
              >
                Restore <span className="sr-only">{r.name}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="pointer-coarse:h-11"
                onClick={() => onDelete(r)}
                disabled={busy}
              >
                Delete for good… <span className="sr-only">{r.name}</span>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
