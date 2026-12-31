import { cn } from "@/lib/utils";

/** The named steps of a page made of steps. `reachable` is the last one that can be opened now. */
export function StepBar({
  steps,
  current,
  reachable,
  onStep,
}: {
  steps: string[];
  current: number;
  reachable: number;
  onStep: (step: number) => void;
}) {
  return (
    <nav aria-label="Steps">
      <ol className="flex gap-1.5">
        {steps.map((name, i) => (
          <li key={name} className="flex-1">
            <button
              type="button"
              aria-current={i === current ? "step" : undefined}
              disabled={i > reachable}
              onClick={() => onStep(i)}
              className={cn(
                "w-full border-t-3 pt-2.5 text-sm transition-colors pointer-coarse:min-h-11 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                i === current
                  ? "border-primary font-semibold text-foreground"
                  : "border-border text-muted-foreground enabled:hover:border-muted-foreground enabled:hover:text-foreground",
                i < current && "border-primary/50",
              )}
            >
              {i + 1}. {name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
