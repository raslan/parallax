import { useMemo } from "react";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import type { ImageFile } from "@/types/image";

/** The images a job left out, and why. A long list scrolls in its own box. */
export function SkippedImages({
  skipped,
  files,
}: {
  skipped: { id: number; reason: string }[];
  files: ImageFile[];
}) {
  const names = useMemo(() => new Map(files.map((f) => [f.id, f.filename])), [files]);
  return (
    <div className="max-w-2xl shrink-0 rounded-lg border border-orange-500/30 bg-orange-500/5 px-4 py-3">
      <p className="text-sm font-medium">
        {skipped.length} image{skipped.length !== 1 ? "s were" : " was"} skipped
      </p>
      <div className="mt-1 text-xs text-muted-foreground">
        <VirtualizedGrid
          mode="list"
          dynamicHeight
          maxHeight="15rem"
          items={skipped}
          getKey={(s) => s.id}
          itemHeight={18}
          renderItem={(s) => (
            <p className="pb-0.5 wrap-anywhere">
              <span className="font-mono">{names.get(s.id) ?? `#${s.id}`}</span> — {s.reason}
            </p>
          )}
        />
      </div>
    </div>
  );
}
