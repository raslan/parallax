import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/useConfirm";
import type { useCoverageActions } from "@/hooks/useCoverageActions";
import { COVERAGE, coverageCount } from "@/lib/coverage";
import { MEDIA_KINDS } from "@/lib/libraryKinds";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";

export interface KindRows {
  kind: CatalogueKind;
  libraryId: number;
  rows: CatalogueRow[];
  loading: boolean;
}

/**
 * What the ticked folders (or the whole library) have computed, per type and measurement, with
 * Compute and Delete that act on exactly that choice.
 */
export function MeasurePanel({
  kinds,
  folders,
  actions,
  onUntick,
  onClear,
}: {
  kinds: KindRows[];
  folders: string[];
  actions: ReturnType<typeof useCoverageActions>;
  onUntick: (path: string) => void;
  onClear: () => void;
}) {
  const confirm = useConfirm();
  const where = folders.length === 0 ? "the whole library" : "the ticked folders";
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {folders.length === 0 ? (
          <p className="text-sm font-medium">Whole library</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {folders.length === 1 ? "1 folder" : `${folders.length} folders`}, and below
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={onClear}>
                Use the whole library
              </Button>
            </div>
            <ul className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {folders.map((f) => (
                <li key={f}>
                  <button
                    type="button"
                    className="flex max-w-56 items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1.5 text-xs hover:bg-accent"
                    aria-label={`Untick ${f}`}
                    onClick={() => onUntick(f)}
                  >
                    <span className="truncate">{f}</span>
                    <X className="size-3 shrink-0" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {kinds.map(({ kind, libraryId, rows, loading }) => (
        <section
          key={kind}
          className="space-y-2"
          aria-label={MEDIA_KINDS.find((k) => k.kind === kind)?.label}
        >
          <h3 className="text-sm font-medium">{MEDIA_KINDS.find((k) => k.kind === kind)?.label}</h3>
          <ul className="space-y-3">
            {COVERAGE[kind].map(({ measurement, label }) => {
              const { have, total } = coverageCount(rows, measurement, folders);
              return (
                <li key={measurement} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm">{label}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {loading ? "…" : `${have.toLocaleString()} / ${total.toLocaleString()}`}
                    </p>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-full bg-primary"
                      style={{ width: total ? `${(have / total) * 100}%` : "0%" }}
                    />
                  </div>
                  <div className="flex gap-2 pointer-coarse:*:h-11">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={actions.running || have === total}
                      onClick={() => void actions.compute(kind, libraryId, measurement, folders)}
                    >
                      Compute {(total - have).toLocaleString()} missing
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={actions.running || have === 0}
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete ${label.toLowerCase()} of ${where}?`,
                          description:
                            "It can be computed again. The files themselves are not touched.",
                          confirmText: "Delete",
                          destructive: true,
                        });
                        if (ok) void actions.forget(kind, measurement, folders);
                      }}
                    >
                      Delete {have.toLocaleString()}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {actions.running && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" />
          {actions.waiting > 0
            ? `Working. ${actions.waiting} more folder${actions.waiting === 1 ? "" : "s"} after this one.`
            : "Working. The counts update when it finishes."}
        </p>
      )}
    </div>
  );
}
