import { ArrowLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type WorkflowStage = "titles" | "matches" | "run" | "machine";

const STEPS: { id: Exclude<WorkflowStage, "machine">; label: string }[] = [
  { id: "titles", label: "Titles" },
  { id: "matches", label: "Matches" },
  { id: "run", label: "Run" },
];

/**
 * The slim bar over a temporary Subtitles workflow (Find subtitles: Titles, Matches, Run; or
 * the Generated and translated section on its own): where it is, a way back to Titles from
 * the matches, and Back to folder. The page stays the folder; this is not a wizard.
 * Props-in/callbacks-out.
 */
export function WorkflowBar({
  stage,
  onTitles,
  onBack,
}: {
  stage: WorkflowStage;
  /** Returns from the matches to the titles; omitted where that makes no sense. */
  onTitles?: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
      {stage === "machine" ? (
        <span className="min-w-0 font-medium max-sm:flex-1">
          Generated and translated subtitles
        </span>
      ) : (
        <ol className="flex items-center gap-1" aria-label="Find subtitles">
          {STEPS.map((s, i) => {
            const current = s.id === stage;
            const back = s.id === "titles" && stage === "matches" && onTitles;
            return (
              <li key={s.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                {back ? (
                  <button
                    type="button"
                    onClick={onTitles}
                    className="touch-target text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {s.label}
                  </button>
                ) : (
                  <span
                    aria-current={current ? "step" : undefined}
                    className={cn(current ? "font-medium text-primary" : "text-muted-foreground")}
                  >
                    {s.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {/* Below `sm` the note goes last, so Back stays on the first line with the steps. */}
      <span className="text-muted-foreground max-sm:order-last max-sm:basis-full">
        {stage === "run"
          ? "The run carries on if you leave; it shows under Activity."
          : "Temporary view. Nothing is changed until you approve."}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto h-7 pointer-coarse:h-11"
        onClick={onBack}
      >
        <ArrowLeft className="mr-1 h-3.5 w-3.5" />
        Back to folder
      </Button>
    </div>
  );
}
