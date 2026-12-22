import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Read-only: this file is an Observatory favorite. */
export function FavoriteMark({ className }: { className?: string }) {
  return (
    <Star
      role="img"
      aria-label="Observatory favorite"
      className={cn("inline size-3 shrink-0 fill-primary align-[-1px] text-primary", className)}
    />
  );
}
