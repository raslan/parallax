import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { OB_HEIGHT } from "@/lib/observatoryControls";
import { cn } from "@/lib/utils";

/**
 * The quick file-name box of "View & Filter": narrows the files being shown as you type.
 * A plain text input with its own clear button (a `type="search"` box adds a second native one);
 * Escape also clears it.
 */
export function QuickSearch({
  value,
  onChange,
  label = "Filter by file name",
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        type="text"
        aria-label={label}
        placeholder="Filter by name…"
        enterKeyHint="done"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value !== "") {
            e.stopPropagation();
            onChange("");
          }
        }}
        className={cn(OB_HEIGHT, "pl-8 pr-7 text-xs")}
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear"
          onClick={() => onChange("")}
          className="touch-target absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3" aria-hidden />
        </button>
      )}
    </div>
  );
}
