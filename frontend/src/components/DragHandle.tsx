import type { ComponentProps } from "react";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** The grip a sortable row is dragged by; spread the row's `attributes` and `listeners` on it. */
export function DragHandle({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "touch-target shrink-0 cursor-grab touch-none rounded p-1 text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing",
        className,
      )}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  );
}
