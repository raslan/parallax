import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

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
