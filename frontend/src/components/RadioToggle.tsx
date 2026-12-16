import { Info } from "lucide-react";
import { TapHint } from "@/components/TapHint";
import { cn } from "@/lib/utils";
import { PICKED } from "@/lib/choiceStyles";

/**
 * Pill-style single choice. `hint` is behind an "i" on the right of the option (a tooltip, or a
 * tap where nothing hovers), not inline copy; `detail` is a short muted tag after the label (e.g.
 * "Fast"); a `disabled` option stays visible but can't be picked.
 */
export function RadioToggle<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: {
    id: T;
    label: string;
    hint?: string;
    detail?: string;
    disabled?: boolean;
    /** Id of an element that explains the option (for a disabled one, why). */
    describedBy?: string;
  }[];
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          // The "i" is a button of its own laid over the pill's right end: a button holds none.
          <div key={opt.id} className="group/option relative flex">
            <button
              type="button"
              disabled={opt.disabled}
              aria-pressed={active}
              aria-describedby={opt.describedBy}
              onClick={() => onChange(opt.id)}
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors pointer-coarse:min-h-11",
                opt.hint && "pr-9",
                active
                  ? PICKED
                  : "border-border bg-background text-muted-foreground group-hover/option:border-border/80 group-hover/option:text-foreground",
                opt.disabled &&
                  "cursor-not-allowed opacity-40 group-hover/option:border-border group-hover/option:text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "h-3.5 w-3.5 shrink-0 rounded-full border-2 transition-colors",
                  active ? "border-px-on-accent bg-px-on-accent" : "border-muted-foreground/40",
                )}
              />
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-left wrap-anywhere">
                <span className="font-medium">{opt.label}</span>
                {opt.detail && (
                  <span className={cn("text-2xs", active ? "opacity-80" : "text-muted-foreground")}>
                    {opt.detail}
                  </span>
                )}
              </span>
            </button>
            {opt.hint && (
              <TapHint content={opt.hint} tooltip={{ side: "top", className: "max-w-[220px]" }}>
                <button
                  type="button"
                  aria-label="About this option"
                  className={cn(
                    "touch-target absolute inset-y-0 right-px flex w-9 cursor-default items-center justify-end pr-3",
                    active ? "text-px-on-accent" : "text-muted-foreground hover:text-foreground",
                    opt.disabled && "opacity-40",
                  )}
                >
                  <Info className="h-3.5 w-3.5" />
                </button>
              </TapHint>
            )}
          </div>
        );
      })}
    </div>
  );
}
