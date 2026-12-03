import type { ComponentProps, ReactNode } from "react";
import { ChevronRight, SlidersHorizontal } from "lucide-react";

/**
 * The bar that opens a page's settings sheet: the current choice at a glance. Goes inside
 * `<SheetTrigger asChild>`, which passes it the ref and the handlers.
 */
export function SettingsSheetTrigger({
  value,
  detail,
  action,
  ...props
}: Omit<ComponentProps<"button">, "value"> & {
  value: ReactNode;
  detail: ReactNode;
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
        <span className="text-muted-foreground">{detail}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        {action}
        <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
