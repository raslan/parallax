import { ArrowUpDown } from "lucide-react";
import type { VideoFile } from "@/types/file";
import type { SplicePreflight } from "@/types/splice";
import type { SortMode } from "@/lib/spliceOrder";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDuration, formatSize } from "@/lib/format";
import { MergeOrderList } from "./MergeOrderList";
import { PreflightError } from "./PreflightError";

const SORTS: { mode: SortMode; label: string }[] = [
  { mode: "name", label: "Name" },
  { mode: "duration", label: "Duration" },
  { mode: "date", label: "Content date" },
  { mode: "added", label: "Added to library" },
  { mode: "modified", label: "Date modified" },
];

export function ArrangeStep({
  files,
  preflight,
  preflightError,
  referenceId,
  onReferenceChange,
  sortMode,
  reverse,
  onSort,
  onReverse,
  onReorder,
  onRemove,
  outputDir,
  onOutputDirChange,
  audioPicks,
  onPickAudio,
}: {
  files: VideoFile[];
  preflight: SplicePreflight | undefined;
  preflightError: string | null;
  referenceId: number | null;
  onReferenceChange: (id: number) => void;
  sortMode: SortMode | null;
  reverse: boolean;
  onSort: (mode: SortMode) => void;
  onReverse: () => void;
  onReorder: (from: number, to: number) => void;
  onRemove: (id: number) => void;
  outputDir: string | null;
  onOutputDirChange: (path: string | null) => void;
  audioPicks: Record<number, number>;
  onPickAudio: (id: number, ordinal: number) => void;
}) {
  const info = new Map((preflight?.files ?? []).map((f) => [f.file_id, f]));
  const reencode = preflight?.verdict === "reencode";

  return (
    <>
      <div>
        <h2 className="text-lg font-semibold">Merge {files.length} files</h2>
        <p className="text-sm text-muted-foreground">
          Drag to set the order. Originals are always kept in{" "}
          <code className="font-mono text-xs">_originals/</code>.
        </p>
      </div>

      <div className="flex items-center gap-2">
        {/* A dropdown: a phone has no room for a row of five. */}
        <Select value={sortMode ?? ""} onValueChange={(v) => onSort(v as SortMode)}>
          <SelectTrigger aria-label="Sort order" className="h-8 min-w-0 flex-1 pointer-coarse:h-11">
            <SelectValue placeholder="Sort by…" />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s.mode} value={s.mode}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" onClick={onReverse} className="pointer-coarse:h-11">
          <ArrowUpDown className="mr-1 h-3.5 w-3.5" />
          Reverse
          {reverse ? " ✓" : ""}
        </Button>
      </div>

      <MergeOrderList
        files={files}
        info={info}
        referenceId={referenceId ?? preflight?.reference_file_id ?? null}
        showReferencePick={reencode}
        audioPicks={audioPicks}
        onPickAudio={onPickAudio}
        onReorder={onReorder}
        onRemove={onRemove}
        onPickReference={onReferenceChange}
      />

      <PreflightError
        error={preflightError}
        outputDir={outputDir}
        onOutputDirChange={onOutputDirChange}
      />

      {preflight && !preflightError && (
        <Alert className={reencode ? "border-orange-500/40" : "border-green-500/30"}>
          <AlertTitle>{reencode ? "Re-encode needed" : "Stream copy — no re-encode"}</AlertTitle>
          <AlertDescription>
            {formatDuration(preflight.total_duration)} total
            {reencode ? " · size depends on quality" : ` · ≈ ${formatSize(preflight.total_size)}`}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
