import { ArrowUpDown } from "lucide-react";
import type { VideoFile } from "@/types/file";
import type { SplicePreflight } from "@/types/splice";
import type { SortDir } from "@/components/FileSelectGrid";
import { SortDirButton } from "@/components/SortDir";
import { VIDEO_SORTS, type FileSort } from "@/lib/fileSort";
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

export function ArrangeStep({
  files,
  preflight,
  preflightError,
  referenceId,
  onReferenceChange,
  sortMode,
  sortDir,
  onSort,
  onSortDir,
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
  /** Null: the order was made by hand, which has no direction, only a reverse. */
  sortMode: FileSort | null;
  sortDir: SortDir;
  onSort: (key: FileSort) => void;
  onSortDir: () => void;
  onReverse: () => void;
  onReorder: (id: number, toId: number) => void;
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
          Drag a file, or type its place, to set the order. Originals are always kept in{" "}
          <code className="font-mono text-xs">_originals/</code>.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <Select value={sortMode ?? ""} onValueChange={(v) => onSort(v as FileSort)}>
          <SelectTrigger aria-label="Sort order" className="h-8 min-w-0 flex-1 pointer-coarse:h-11">
            <SelectValue placeholder="Sort by…" />
          </SelectTrigger>
          <SelectContent>
            {VIDEO_SORTS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {sortMode ? (
          <SortDirButton dir={sortDir} onToggle={onSortDir} className="shrink-0" />
        ) : (
          <Button size="sm" variant="outline" onClick={onReverse} className="pointer-coarse:h-11">
            <ArrowUpDown className="mr-1 h-3.5 w-3.5" />
            Reverse
          </Button>
        )}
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
