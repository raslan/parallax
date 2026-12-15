import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ImageDetection } from "@/types/image";

const name = (label: string) => label.replace(/_/g, " ").toLowerCase();
const percent = (confidence: number) => `${(confidence * 100).toFixed(0)}%`;

/** How many detections an image has; hovering lists them. */
export function DetectionBadge({ detections }: { detections: ImageDetection[] }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            aria-label={`${detections.length} detections`}
            className="rounded bg-destructive/90 px-1 py-0.5 text-3xs text-white cursor-default"
          >
            {detections.length}
          </span>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-[220px]">
          <div className="space-y-0.5">
            {detections.map((d) => (
              <div key={d.id} className="flex justify-between gap-3">
                <span className="text-muted-foreground truncate">{name(d.label)}</span>
                <span className="font-mono tabular-nums shrink-0">{percent(d.confidence)}</span>
              </div>
            ))}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** The same list written out, for the viewer where there is no hover. */
export function DetectionList({ detections }: { detections: ImageDetection[] }) {
  return (
    <ul
      aria-label="Detections"
      className="flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-xs text-white/70"
    >
      {detections.map((d) => (
        <li key={d.id}>
          {name(d.label)} {percent(d.confidence)}
        </li>
      ))}
    </ul>
  );
}
