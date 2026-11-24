import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** The LIVE badge shown on an image that is a Live Photo with a paired clip. */
export function LiveBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="secondary"
      title="Live Photo"
      className={cn("px-1.5 py-0 text-3xs tracking-wide", className)}
    >
      LIVE
    </Badge>
  );
}
