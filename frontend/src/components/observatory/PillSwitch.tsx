import { useRef } from "react";
import type { LucideIcon } from "lucide-react";
import { OB_INSET_SEGMENT, OB_SEGMENT } from "@/lib/observatoryControls";
import { cn } from "@/lib/utils";

/**
 * A pill-shaped single choice (radio group): Browse / Favorites, All / Photos / Videos.
 * One tab stop (the checked option); arrow keys, Home and End move and select.
 */
export function PillSwitch<T extends string>({
  label,
  value,
  onChange,
  options,
  inset = false,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; icon?: LucideIcon }[];
  /** The choice sits as its own pill inside the group's border, for a page's main switch. */
  inset?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = options.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    onChange(options[next]!.id);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "inline-flex rounded-(--ob-radius-pill) border border-border text-xs",
        // Inset segments are shorter than a finger, so nothing may clip their hit area.
        inset ? "gap-0.5 p-0.5" : "overflow-hidden",
      )}
    >
      {options.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          tabIndex={value === o.id ? 0 : -1}
          onClick={() => onChange(o.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={cn(
            inset ? [OB_INSET_SEGMENT, "touch-target rounded-(--ob-radius-pill)"] : OB_SEGMENT,
            "inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            value === o.id ? "bg-primary/20 text-foreground" : "text-muted-foreground",
          )}
        >
          {o.icon && <o.icon className="size-3.5 shrink-0" aria-hidden />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
