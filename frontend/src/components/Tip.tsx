import type { ComponentProps, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Themed tooltip around a single element (usually an icon-only button). Unlike
 * the native `title` attribute it also appears on keyboard focus. Wrap the
 * element directly: `<Tip label="Refresh"><button …/></Tip>`.
 */
export function Tip({
  label,
  side,
  className,
  children,
}: {
  label: ReactNode;
  side?: ComponentProps<typeof TooltipContent>["side"];
  /** For the bubble, e.g. a width cap on a sentence. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side={side} className={className}>
          {label}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
