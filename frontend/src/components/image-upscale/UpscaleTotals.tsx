import { SelectionResultLead } from "@/components/SelectionBar";
import { cn } from "@/lib/utils";

const TOO_LARGE = "Too large — pick a smaller size";

/** The size the largest selected image would become, or that it is over the limit. */
export function UpscaleSelectionResult({
  out,
  overCap,
  className,
}: {
  out: { w: number; h: number } | null;
  overCap: boolean;
  className?: string;
}) {
  if (overCap) return <span className={cn("text-orange-400", className)}>{TOO_LARGE}</span>;
  if (!out) return null;
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <SelectionResultLead />
      <span className="tabular-nums">
        {out.w}×{out.h}
      </span>
    </span>
  );
}
