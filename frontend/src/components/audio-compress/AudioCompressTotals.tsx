import { TrendingDown } from "lucide-react";
import { SelectionResultLead } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { Badge } from "@/components/ui/badge";
import { audioSavingsPct } from "@/lib/audioCompress";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

type Total = { count: number; size: number; estimated: number };

/** What the options would do: for the selection, or for every file in view while there is none. */
export function AudioCompressTotals({ view, selected }: { view: Total; selected: Total }) {
  const useSel = selected.count > 0;
  const target = useSel ? selected : view;
  const savings = audioSavingsPct(target.size, target.estimated);
  const cards = [
    {
      label: "Selected",
      value: `${selected.count}`,
      sub: `file${selected.count !== 1 ? "s" : ""}`,
    },
    {
      label: "Current size",
      value: formatSize(target.size),
      sub: useSel ? "for selection" : "files shown",
    },
    {
      label: "Estimated output",
      value: formatSize(target.estimated),
      sub: useSel ? "for selection" : "if all selected",
    },
    { label: "Estimated savings", value: `−${savings}%`, sub: "est. ±5%", accent: savings > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-2">
      {cards.map(({ label, value, sub, accent }) => (
        <div key={label} className="rounded-lg border border-border/50 bg-muted/10 px-3 py-2">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </p>
          <p
            className={cn(
              "text-lg font-light tabular-nums",
              accent ? "text-green-400" : "text-foreground",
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

/** What the options would make of the whole selection. */
export function AudioSelectionEstimate({ size, estimated }: Total) {
  return (
    <span className="flex items-center gap-2">
      <SelectionResultLead />
      <span className="tabular-nums">{formatSize(estimated)}</span>
      <TapHint content="Estimate. The real size can differ." tooltip>
        <Badge
          variant="secondary"
          className={cn(
            "touch-target font-mono text-xs",
            estimated <= size ? "text-green-400 bg-green-400/10" : "text-red-400 bg-red-400/10",
          )}
        >
          <TrendingDown className="h-3 w-3 mr-1" />
          {estimated <= size ? "-" : "+"}
          {size > 0 ? Math.abs(Math.round(((size - estimated) / size) * 100)) : 0}%
        </Badge>
      </TapHint>
    </span>
  );
}
