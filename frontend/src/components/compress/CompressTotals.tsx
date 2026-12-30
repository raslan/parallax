import { estimateLabel } from "@/lib/compressEstimate";
import { savingsPct, type Totals } from "@/lib/compressFile";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

type Card = { label: string; value: string; sub: string; accent?: boolean; warn?: boolean };

const files = (n: number) => `${n} file${n !== 1 ? "s" : ""}`;

function savingsCard({ size, estimated, rough }: Totals): Card {
  const diff = size - estimated;
  const pct = savingsPct(size, estimated);
  // The same wording as each row: a small change reads "About the same", not a warning.
  const tone = estimateLabel(estimated, size).tone;
  const base =
    tone === "grow"
      ? `Files would grow ${Math.abs(pct)}% — try a higher CRF`
      : tone === "same"
        ? "About the same size · est. ±20%"
        : `${pct}% reduction · est. ±20%`;
  return {
    label: "Estimated savings",
    value: diff < 0 ? `+${formatSize(Math.abs(diff))}` : `−${formatSize(diff)}`,
    sub: rough > 0 ? `${base} · includes rough guesses` : base,
    accent: tone === "shrink",
    warn: tone === "grow",
  };
}

/** What the settings would do: for the selection, or for every file in view while there is none. */
export function CompressTotals({ view, selected }: { view: Totals; selected: Totals }) {
  const target = selected.count > 0 ? selected : view;
  const cards: Card[] = [
    { label: "In view", value: formatSize(view.size), sub: files(view.count) },
    { label: "Selected", value: formatSize(selected.size), sub: files(selected.count) },
    {
      label: "Estimated output",
      value: formatSize(target.estimated),
      sub: selected.count > 0 ? "for selection" : "if all selected",
    },
    savingsCard(target),
  ];
  return (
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
  );
}
