import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { SelectionResultLead } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { Badge } from "@/components/ui/badge";
import { estimateLabel } from "@/lib/compressEstimate";
import type { Totals } from "@/lib/compressFile";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE_CLASS = {
  grow: "text-red-400",
  shrink: "text-green-400",
  same: "text-muted-foreground",
  none: "text-muted-foreground",
} as const;
const BADGE_TONE = {
  grow: "text-red-400 bg-red-400/10",
  shrink: "text-green-400 bg-green-400/10",
  same: "text-muted-foreground",
  none: "text-muted-foreground",
} as const;
const ROUGH_HINT =
  "Rough estimate: Parallax has no measured model for this file or encoder, so it uses a flat guess per codec.";

type Estimate = { size: number; bytes: number; rough: boolean };

/** What the settings would make of one file, on its card. */
export function EstimateBadge({ size, bytes, rough }: Estimate) {
  const label = estimateLabel(bytes, size);
  return (
    <span
      title={rough ? ROUGH_HINT : undefined}
      className={cn(
        "text-3xs font-semibold px-1.5 py-0.5 rounded bg-black/60 font-mono",
        TONE_CLASS[label.tone],
      )}
    >
      {rough && label.tone !== "none" ? "~" : ""}
      {label.text}
    </span>
  );
}

/** The same in a list row, under the "Estimated" and "Savings" headings. */
export function EstimateCells({ size, bytes, rough }: Estimate) {
  const label = estimateLabel(bytes, size);
  return (
    <>
      <span
        className={cn(
          "text-xs shrink-0 w-16 text-right font-mono stacked:before:content-['→_']",
          label.tone === "grow" ? "text-red-400" : "text-muted-foreground",
        )}
      >
        {formatSize(bytes)}
      </span>
      <span
        title={rough ? ROUGH_HINT : undefined}
        className={cn("text-xs shrink-0 w-24 text-right font-semibold", TONE_CLASS[label.tone])}
      >
        {rough && label.tone !== "none" ? "~" : ""}
        {label.text}
      </span>
    </>
  );
}

/** What the settings would make of the whole selection. */
export function SelectionEstimate({ totals }: { totals: Totals }) {
  const label = estimateLabel(totals.estimated, totals.size);
  const Icon = label.tone === "grow" ? TrendingUp : label.tone === "shrink" ? TrendingDown : Minus;
  return (
    <span className="flex items-center gap-2 text-sm">
      <SelectionResultLead />
      <span className="tabular-nums">{formatSize(totals.estimated)}</span>
      <TapHint
        content={`Estimate. The real size can differ by about 20%.${
          totals.rough > 0 ? " Some files use a rough guess." : ""
        }`}
        tooltip
      >
        <Badge
          variant="secondary"
          className={cn("touch-target font-mono text-xs", BADGE_TONE[label.tone])}
        >
          <Icon aria-hidden className="h-3 w-3 mr-1" />
          {totals.rough > 0 ? "~" : ""}
          {label.text}
          {totals.rough > 0 && <span className="sr-only"> (rough estimate)</span>}
        </Badge>
      </TapHint>
    </span>
  );
}
