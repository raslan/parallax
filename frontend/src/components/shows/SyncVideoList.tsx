import { ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface Row {
  id: number;
  title: string;
  /** Beside the title, e.g. a percentage. */
  detail?: string;
  /** Under the title, e.g. why it failed. */
  reason?: string | null;
}

/** One foldable group of a sync's videos, such as "Waiting (12)". Nothing when it is empty. */
export function SyncVideoList({
  label,
  rows,
  startOpen = false,
  note,
}: {
  label: string;
  rows: Row[];
  startOpen?: boolean;
  note?: string;
}) {
  if (rows.length === 0) return null;
  return (
    <Collapsible defaultOpen={startOpen}>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 py-1 text-left text-xs font-medium tabular-nums pointer-coarse:min-h-11">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
        {label} ({rows.length})
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul aria-label={label} className="max-h-60 space-y-1 overflow-y-auto pl-5">
          {rows.map((v) => (
            <li key={v.id} className="text-xs">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 wrap-anywhere">{v.title || "Untitled"}</span>
                {v.detail && <span className="shrink-0 tabular-nums">{v.detail}</span>}
              </div>
              {v.reason && <p className="text-muted-foreground wrap-anywhere">{v.reason}</p>}
            </li>
          ))}
        </ul>
        {note && <p className="pt-1 pl-5 text-xs text-muted-foreground">{note}</p>}
      </CollapsibleContent>
    </Collapsible>
  );
}
