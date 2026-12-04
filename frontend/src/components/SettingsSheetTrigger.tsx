import type { ComponentProps, ReactNode } from "react";
import { ChevronRight, SlidersHorizontal } from "lucide-react";

// A no-break space holds the dot on to what is before it, so a wrapped line never starts with one.
const DOT = `${String.fromCharCode(0xa0)}· `;

/**
 * The bar that opens a sheet of settings: the current choice at a glance. Goes inside
 * `<SheetTrigger asChild>`, which passes it the ref and the handlers.
 */
export function SettingsSheetTrigger({
  value,
  details,
  action,
  ...props
}: Omit<ComponentProps<"button">, "value"> & {
  value: ReactNode;
  /** The choices after the first, shown dot separated; falsy ones are left out. */
  details: (string | false | undefined)[];
  /** What the bar opens, e.g. "Encoding settings". */
  action: string;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/15"
      {...props}
    >
      <SlidersHorizontal className="h-4 w-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 text-sm wrap-anywhere md:truncate">
        <span className="font-medium">{value}</span>
        <span className="text-muted-foreground">
          {details
            .filter(Boolean)
            .map((d) => DOT + d)
            .join("")}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        {action}
        <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
