import { useId, useState } from "react";
import { ChevronRight, Loader2, SlidersHorizontal } from "lucide-react";
import type { Library } from "@/types/library";
import type { ResolutionPreset } from "@/types/compress";
import type { ImageCompressFormat } from "@/types/imageCompress";
import { FORMAT_LABEL, type CompressTotals } from "@/lib/imageCompress";
import { LibraryBar, KeepOriginalsToggle } from "@/components/LibraryBar";
import { RadioToggle } from "@/components/RadioToggle";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { formatSize } from "@/lib/format";

/**
 * Library bar with the Keep originals switch, the trigger bar ("JPEG · quality 80 · max 1080p")
 * and the non-modal "Compression settings" Sheet with its estimate cards. Props-in /
 * callbacks-out like `CompressEstimatePanel`: the page owns the state and the estimate query.
 */
export function ImageCompressPanel({
  libraries,
  libraryId,
  onLibraryChange,
  keepOriginal,
  onKeepOriginalChange,
  format,
  onFormatChange,
  quality,
  onQualityChange,
  resolutions,
  maxResolution,
  onMaxResolutionChange,
  strip,
  onStripChange,
  loaded,
  fileCount,
  libraryBytes,
  selectedCount,
  selectedBytes,
  selection,
  library,
  sampleCount,
  budgetExhausted = false,
  estimating,
  stale,
}: {
  libraries: Pick<Library, "id" | "name" | "path">[];
  libraryId: number | null;
  onLibraryChange: (id: number) => void;
  keepOriginal: boolean;
  onKeepOriginalChange: (v: boolean) => void;
  format: ImageCompressFormat;
  onFormatChange: (f: ImageCompressFormat) => void;
  quality: number;
  onQualityChange: (n: number) => void;
  resolutions: ResolutionPreset[];
  /** A preset id from `GET /compress/resolutions`; "original" means no cap. */
  maxResolution: string;
  onMaxResolutionChange: (id: string) => void;
  strip: boolean;
  onStripChange: (v: boolean) => void;
  /** The library's images have loaded (the estimate cards need them). */
  loaded: boolean;
  fileCount: number;
  libraryBytes: number;
  selectedCount: number;
  selectedBytes: number;
  selection: CompressTotals;
  library: CompressTotals;
  /** Samples the last estimate used; null until one has arrived. */
  sampleCount: number | null;
  /** The last estimate stopped sampling at its time limit. */
  budgetExhausted?: boolean;
  estimating: boolean;
  /** The shown estimate is for an earlier selection or settings; its sample text is held back. */
  stale: boolean;
}) {
  const [open, setOpen] = useState(false);
  const stripId = useId();
  const selectedResolution = resolutions.find((r) => r.id === maxResolution);
  const capped = selectedResolution && selectedResolution.id !== "original";
  const lossy = format !== "png";

  const useSelected = selectedCount > 0;
  const totals = useSelected ? selection : library;
  const haveEstimate = sampleCount !== null && totals.sizeIn > 0;
  const diff = totals.sizeIn - totals.sizeOut;
  const pct = totals.sizeIn > 0 ? Math.round((Math.abs(diff) / totals.sizeIn) * 100) : 0;
  const grows = haveEstimate && diff < 0;

  const cards: { label: string; value: string; sub: string; accent?: boolean; warn?: boolean }[] = [
    {
      label: "Library",
      value: formatSize(libraryBytes),
      sub: `${fileCount} image${fileCount !== 1 ? "s" : ""}`,
    },
    {
      label: "Selected",
      value: formatSize(selectedBytes),
      sub: `${selectedCount} image${selectedCount !== 1 ? "s" : ""}`,
    },
    {
      label: "Estimated output",
      value: haveEstimate ? formatSize(totals.sizeOut) : "—",
      sub: useSelected ? "for selection" : "if all selected",
    },
    {
      label: "Estimated savings",
      value: haveEstimate ? (grows ? `+${formatSize(-diff)}` : `−${formatSize(diff)}`) : "—",
      sub: !haveEstimate
        ? estimating
          ? "Estimating…"
          : "No estimate yet"
        : grows
          ? `Files would grow ${pct}%`
          : `${pct}% reduction`,
      accent: haveEstimate && !grows,
      warn: grows,
    },
  ];

  return (
    <TooltipProvider delayDuration={150}>
      <div className="shrink-0 space-y-3">
        <LibraryBar
          libraries={libraries}
          libraryId={libraryId}
          onLibraryChange={onLibraryChange}
          right={
            <KeepOriginalsToggle
              checked={keepOriginal}
              onChange={onKeepOriginalChange}
              hint="The original goes to _quarantine/. Restore it from Quarantined when the new file has a different name (for example HEIC to JPEG). If the new file keeps the original's name, rename or delete it first, because Restore will not overwrite it"
            />
          }
        />

        <Sheet open={open} onOpenChange={setOpen} modal={false}>
          <SheetTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/15"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-medium">{FORMAT_LABEL[format]}</span>
                <span className="text-muted-foreground">
                  {lossy && ` · quality ${quality}`}
                  {capped && ` · max ${selectedResolution.label}`}
                  {strip && " · metadata stripped"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                Compression settings
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </button>
          </SheetTrigger>

          <PanelSheetContent
            overlay={false}
            onInteractOutside={() => setOpen(false)}
            className="w-136 max-w-[92vw] gap-4 overflow-y-auto bg-card sm:w-152"
          >
            <SheetHeader>
              <SheetTitle>Compression settings</SheetTitle>
              <SheetDescription>
                Format, quality and size, with an estimate worked out from a few sample images.
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-4">
              <div className="divide-y divide-border/40 rounded-lg border border-border/50 bg-muted/10">
                <div className="space-y-2 px-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-foreground">Format</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground/60">
                      HEIC, HEIF and AVIF are never written. With Same format they are saved as
                      JPEG.
                    </p>
                  </div>
                  <RadioToggle
                    value={format}
                    onChange={onFormatChange}
                    options={(Object.keys(FORMAT_LABEL) as ImageCompressFormat[]).map((id) => ({
                      id,
                      label: FORMAT_LABEL[id],
                      hint:
                        id === "webp"
                          ? "Always lossy at the chosen quality, even from a PNG"
                          : id === "png"
                            ? "Lossless, so only size and metadata change"
                            : undefined,
                    }))}
                  />
                </div>

                {lossy && (
                  <div className="space-y-2 px-4 py-4">
                    <div>
                      <p className="text-xs font-medium text-foreground">Quality</p>
                      <p className="mt-0.5 text-2xs text-muted-foreground/60">
                        Lower = smaller file, more visible loss.
                      </p>
                    </div>
                    <span className="font-mono text-2xl font-light tabular-nums text-foreground">
                      {quality}
                    </span>
                    <Slider
                      min={1}
                      max={100}
                      step={1}
                      value={[quality]}
                      onValueChange={([v]) => onQualityChange(v ?? quality)}
                      aria-label="Quality"
                      data-testid="quality-slider"
                    />
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>1 smallest</span>
                      <span>100 best</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2 px-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-foreground">Max resolution</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground/60">
                      Shrink images whose short side is above this. Smaller images are left alone.
                    </p>
                  </div>
                  <RadioToggle
                    value={maxResolution}
                    onChange={onMaxResolutionChange}
                    options={resolutions.map((r) => ({ id: r.id, label: r.label }))}
                  />
                </div>

                <div className="space-y-2 px-4 py-4">
                  <div className="flex items-center gap-3">
                    <Switch id={stripId} checked={strip} onCheckedChange={onStripChange} />
                    <label htmlFor={stripId} className="cursor-pointer select-none text-sm">
                      Strip metadata
                    </label>
                  </div>
                  <p className="text-2xs text-muted-foreground/60">
                    Removes EXIF and GPS. The colour profile is kept.
                  </p>
                </div>
              </div>

              {loaded && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-3">
                    {cards.map(({ label, value, sub, accent, warn }) => (
                      <div
                        key={label}
                        className={cn(
                          "rounded-lg border bg-muted/10 px-4 py-3",
                          warn ? "border-orange-500/30" : "border-border/50",
                        )}
                      >
                        <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                          {label}
                        </p>
                        <p
                          className={cn(
                            "mt-1 text-xl font-light tabular-nums",
                            warn
                              ? "text-orange-400"
                              : accent
                                ? "text-green-400"
                                : "text-foreground",
                          )}
                        >
                          {value}
                        </p>
                        <p className="mt-0.5 text-2xs text-muted-foreground/60">{sub}</p>
                      </div>
                    ))}
                  </div>
                  <p className="flex items-center gap-2 text-2xs text-muted-foreground/70">
                    {estimating && (
                      <Loader2
                        className="h-3 w-3 shrink-0 animate-spin"
                        role="status"
                        aria-label="Estimating"
                      />
                    )}
                    {stale
                      ? "Estimating…"
                      : sampleCount !== null &&
                        `Estimated from ${sampleCount} sample image${sampleCount !== 1 ? "s" : ""}, real size can differ${budgetExhausted ? ". Stopped at the time limit" : ""}`}
                  </p>
                  {!stale && sampleCount !== null && totals.notEstimated.length > 0 && (
                    <p className="text-2xs text-muted-foreground/70">
                      Not estimated: {totals.notEstimated.map((g) => g.toUpperCase()).join(", ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          </PanelSheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
