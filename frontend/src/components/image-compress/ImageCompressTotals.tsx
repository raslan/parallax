import { Loader2, TrendingDown } from "lucide-react";
import { SelectionResultLead } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { Badge } from "@/components/ui/badge";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { formatSize } from "@/lib/format";
import type { CompressTotals } from "@/lib/imageCompress";
import { cn } from "@/lib/utils";

type Card = { label: string; value: string; sub: string; accent?: boolean; warn?: boolean };

const images = (n: number) => `${n} image${n !== 1 ? "s" : ""}`;
const samples = (n: number) => `${n} sample image${n !== 1 ? "s" : ""}`;

/** What the options would do: for the selection, or for every image in view while there is none. */
export function ImageCompressTotals({
  fileCount,
  viewBytes,
  selectedCount,
  selectedBytes,
  selection,
  view,
  sampleCount,
  budgetExhausted,
  estimating,
  stale,
}: {
  fileCount: number;
  viewBytes: number;
  selectedCount: number;
  selectedBytes: number;
  selection: CompressTotals;
  view: CompressTotals;
  sampleCount: number | null;
  budgetExhausted: boolean;
  estimating: boolean;
  stale: boolean;
}) {
  const useSelected = selectedCount > 0;
  const totals = useSelected ? selection : view;
  const haveEstimate = sampleCount !== null && totals.sizeIn > 0;
  const diff = totals.sizeIn - totals.sizeOut;
  const pct = totals.sizeIn > 0 ? Math.round((Math.abs(diff) / totals.sizeIn) * 100) : 0;
  const grows = haveEstimate && diff < 0;

  const cards: Card[] = [
    { label: "In view", value: formatSize(viewBytes), sub: images(fileCount) },
    { label: "Selected", value: formatSize(selectedBytes), sub: images(selectedCount) },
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
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {cards.map(({ label, value, sub, accent, warn }) => (
          <div
            key={label}
            className={cn(
              "rounded-lg border bg-muted/10 px-3 py-2",
              warn ? "border-orange-500/30" : "border-border/50",
            )}
          >
            <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
              {label}
            </p>
            <p
              className={cn(
                "text-lg font-light tabular-nums",
                warn ? "text-orange-400" : accent ? "text-green-400" : "text-foreground",
              )}
            >
              {value}
            </p>
            <p className="text-2xs text-muted-foreground">{sub}</p>
          </div>
        ))}
      </div>
      <p className="flex items-center gap-2 text-2xs text-muted-foreground">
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
            `Estimated from ${samples(sampleCount)}, real size can differ${budgetExhausted ? ". Stopped at the time limit" : ""}`}
      </p>
      {!stale && sampleCount !== null && totals.notEstimated.length > 0 && (
        <p className="text-2xs text-muted-foreground">
          Not estimated: {totals.notEstimated.map((g) => g.toUpperCase()).join(", ")}
        </p>
      )}
    </div>
  );
}

/** What the options would make of the whole selection, with a spinner while it is worked out. */
export function ImageSelectionEstimate({
  totals,
  sampleCount,
  estimating,
}: {
  totals: CompressTotals;
  sampleCount: number | null;
  estimating: boolean;
}) {
  const isDesktop = useIsDesktop();
  const have = sampleCount !== null && totals.sizeIn > 0;
  const pct =
    totals.sizeIn > 0 ? Math.round(((totals.sizeIn - totals.sizeOut) / totals.sizeIn) * 100) : 0;
  return (
    // One item of the row, so the spinner never takes a line away from its figures.
    <span className="flex items-center gap-3 empty:hidden">
      {have && (
        <span className="flex items-center gap-2">
          <SelectionResultLead />
          <span className="tabular-nums">{formatSize(totals.sizeOut)}</span>
          <TapHint content={`Estimated from ${samples(sampleCount)}, real size can differ`} tooltip>
            <Badge
              variant="secondary"
              className={cn(
                "touch-target font-mono text-xs",
                pct > 0 && "text-green-400 bg-green-400/10",
                pct < 0 && "text-red-400 bg-red-400/10",
              )}
            >
              <TrendingDown className="h-3 w-3 mr-1" />
              {pct > 0 ? `-${pct}%` : pct < 0 ? `+${Math.abs(pct)}%` : "0%"}
            </Badge>
          </TapHint>
        </span>
      )}
      {estimating && (
        <span className="flex items-center gap-2">
          {!isDesktop && !have && <SelectionResultLead />}
          <Loader2
            data-testid="estimate-spinner"
            className="h-3.5 w-3.5 animate-spin text-muted-foreground"
            aria-hidden
          />
        </span>
      )}
    </span>
  );
}
