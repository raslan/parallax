import { GalleryVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Switches the open file between the regular viewer and Feed. Pressed while Feed is on. */
export function FeedToggle({
  on,
  onToggle,
  className,
}: {
  on: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label="Feed"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        "touch-target transition-colors hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        on ? "text-white" : "text-white/70",
        className,
      )}
    >
      <GalleryVertical className="h-5 w-5" aria-hidden />
    </button>
  );
}
