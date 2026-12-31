import { Fragment } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type Step = {
  name: string;
  /** What was chosen in it so far. */
  note?: string;
};

/** The trail of a page made of steps. `reachable` is the last one that can be opened now. */
export function StepBar({
  steps,
  current,
  reachable,
  onStep,
}: {
  steps: Step[];
  current: number;
  reachable: number;
  onStep: (step: number) => void;
}) {
  return (
    <nav aria-label="Steps">
      <ol className="-ml-1.5 flex items-center gap-1 md:gap-2">
        {steps.map(({ name, note }, i) => {
          const done = i < current;
          return (
            <Fragment key={name}>
              {i > 0 && (
                <li
                  aria-hidden
                  className={cn(
                    "h-px w-3 shrink-0 transition-colors md:w-9",
                    i <= current ? "bg-primary/60" : "bg-border",
                  )}
                />
              )}
              <li className="min-w-0">
                <button
                  type="button"
                  aria-label={`${i + 1}. ${name}${note ? `, ${note}` : ""}`}
                  aria-current={i === current ? "step" : undefined}
                  disabled={i > reachable}
                  onClick={() => onStep(i)}
                  className="group flex min-h-11 max-w-full items-center gap-2 rounded-md px-1.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-colors",
                      i === current && "border-primary bg-primary text-primary-foreground",
                      done && "border-transparent bg-primary/20 text-primary",
                      i > current &&
                        "border-border text-muted-foreground group-enabled:group-hover:border-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className="min-w-0 leading-tight">
                    <span
                      className={cn(
                        "block text-sm transition-colors",
                        i === current
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground group-enabled:group-hover:text-foreground",
                      )}
                    >
                      {name}
                    </span>
                    {note && (
                      <span className="hidden max-w-48 truncate text-xs text-muted-foreground md:block">
                        {note}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
