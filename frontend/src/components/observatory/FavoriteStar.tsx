import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The favorite toggle. Its clicks and keys stay with it, so a star inside a tile or row never
 * opens the viewer, plays, or triggers the audio Space shortcut. With `reveal` an un-starred
 * star hides until hover or focus (always shown on touch); a starred one is always visible.
 */
export function FavoriteStar({
  favorite,
  label,
  onToggle,
  reveal = false,
  className,
}: {
  favorite: boolean;
  /** The item's name; the button reads "Favorite <label>". */
  label: string;
  onToggle: () => void;
  reveal?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Favorite ${label}`}
      aria-pressed={favorite}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        "touch-target flex size-7 shrink-0 items-center justify-center rounded-full transition-opacity focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        reveal &&
          !favorite &&
          "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100",
        className,
      )}
    >
      <Star
        aria-hidden
        className={cn("size-4", favorite ? "fill-primary text-primary" : "text-current opacity-70")}
      />
    </button>
  );
}
