import { X } from "lucide-react";
import { SortDirIcon } from "@/components/SortDir";
import { OB_CONTROL } from "@/lib/observatoryControls";
import type { activeViewChips } from "@/lib/observatoryViewOptions";
import { cn } from "@/lib/utils";

/** What is active on the page, each chip a button that puts that one thing back. */
export function ViewChips({ chips }: { chips: ReturnType<typeof activeViewChips> }) {
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Active view and filters" className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <li key={chip.id} className="min-w-0 max-w-full">
          <button
            type="button"
            aria-label={`Remove ${chip.label}${
              chip.dir ? `, ${chip.dir === "asc" ? "ascending" : "descending"}` : ""
            }`}
            onClick={chip.remove}
            className={cn(
              OB_CONTROL,
              "flex max-w-full items-center gap-1.5 rounded-(--ob-radius-pill) bg-primary/20 text-xs text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            <span className="min-w-0 truncate">{chip.label}</span>
            {chip.dir && <SortDirIcon dir={chip.dir} className="size-3.5 shrink-0" />}
            <X className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
