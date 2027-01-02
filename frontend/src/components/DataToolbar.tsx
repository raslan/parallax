import { LayoutGrid, List, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PICKED } from "@/lib/choiceStyles";
import { isEnter } from "@/lib/enterKey";

export function ToolbarSearch({
  value,
  onChange,
  placeholder = "Search files…",
  label = placeholder,
  onEnter,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Enter steps through what was found; `back` with Shift. */
  onEnter?: (back: boolean) => void;
  placeholder?: string;
  /** The box's accessible name; the placeholder when not given. */
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative w-48", className)}>
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        aria-label={label}
        placeholder={placeholder}
        enterKeyHint={onEnter ? "next" : "done"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (onEnter && isEnter(e)) onEnter(e.shiftKey);
          if (e.key === "Escape" && value !== "") {
            e.stopPropagation();
            onChange("");
          }
        }}
        className="h-8 w-full rounded-md border border-input bg-transparent pl-7 pr-7 text-sm focus:outline-hidden focus:ring-1 focus:ring-ring"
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

export type ViewMode = "grid" | "list";

export function ViewToggle({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (v: ViewMode) => void;
}) {
  const item = (mode: ViewMode, label: string, Icon: typeof List) => (
    <button
      type="button"
      onClick={() => onChange(mode)}
      aria-label={label}
      aria-pressed={value === mode}
      title={label}
      data-testid={`view-${mode}`}
      className={cn(
        "flex h-8 w-8 items-center justify-center transition-colors pointer-coarse:h-full pointer-coarse:w-11",
        value === mode ? PICKED : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
  return (
    // On touch the box, border and all, is as tall as the controls beside it.
    <div className="flex overflow-hidden rounded-md border border-border pointer-coarse:h-11">
      {item("grid", "Grid view", LayoutGrid)}
      {item("list", "List view", List)}
    </div>
  );
}
