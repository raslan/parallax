import type { ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { useDrawer } from "@/hooks/useDrawer";
import { cn } from "@/lib/utils";

/**
 * One setting of a drawer: closed it shows its value, open its controls. Several can be open.
 * With no `children` it is a plain row, for a setting that is only there or not.
 */
export function SettingsSection({
  id,
  title,
  value,
  drawer,
  onRemove,
  children,
}: {
  id: string;
  title: string;
  value: string;
  drawer: Pick<ReturnType<typeof useDrawer>, "sections">;
  /** For a setting that was added from a list: takes it out again. */
  onRemove?: () => void;
  children?: ReactNode;
}) {
  const open = drawer.sections.isOpen(id);
  const row = (
    <>
      <span className="shrink-0 text-sm font-medium">{title}</span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-right text-xs text-muted-foreground transition-opacity",
          children && open && "opacity-0",
        )}
      >
        {value}
      </span>
    </>
  );
  const remove = onRemove && (
    <IconButton
      label={`Remove ${title}`}
      onClick={onRemove}
      className="touch-target mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/20 hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <X className="h-3.5 w-3.5" aria-hidden />
    </IconButton>
  );
  const frame = "min-w-0 overflow-hidden rounded-lg border border-border/60 bg-px-elevated";

  if (!children) {
    return (
      <div className={cn(frame, "flex items-center")}>
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3">{row}</div>
        {remove}
      </div>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={(v) => drawer.sections.setOpen(id, v)} className={frame}>
      <div className="flex items-center">
        <CollapsibleTrigger className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 text-left transition-colors hover:bg-accent/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {row}
          <ChevronDown
            aria-hidden
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </CollapsibleTrigger>
        {remove}
      </div>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-section-close data-[state=open]:animate-section-open">
        <div className="space-y-3 px-3 pb-4 pt-1">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
