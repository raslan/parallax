import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/** A single choice among a few, on the shared ToggleGroup. */
export function ChoiceGroup<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  className,
  itemClassName,
}: {
  label: string;
  /** A value no option has leaves them all unpicked. */
  value: T | null | undefined;
  options: readonly { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label={label}
      value={String(value)}
      // An empty string is a click on the picked one, which must stay picked.
      onValueChange={(next) => {
        const option = options.find((o) => String(o.value) === next);
        if (option) onChange(option.value);
      }}
      className={cn("flex-wrap justify-start", className)}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={String(o.value)}
          value={String(o.value)}
          title={o.title}
          className={cn(
            "h-auto min-h-8 px-2.5 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11",
            "data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-px-on-accent",
            itemClassName,
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
