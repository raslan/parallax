import { setCardShape, useCardShape } from "@/hooks/useCardShape";
import { PICKED } from "@/lib/choiceStyles";
import { CARD_SHAPES, type CardKind } from "@/lib/fileCard";
import { cn } from "@/lib/utils";

/** 4:3 or 16:9 pictures on the cards of one kind, on every page that shows them. */
export function CardShapeToggle({ kind }: { kind: CardKind }) {
  const shape = useCardShape(kind);
  return (
    <div
      role="group"
      aria-label="Picture shape"
      className="flex overflow-hidden rounded-md border border-border pointer-coarse:h-11"
    >
      {CARD_SHAPES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={shape === s}
          onClick={() => setCardShape(kind, s)}
          className={cn(
            "h-8 px-2.5 text-xs tabular-nums transition-colors pointer-coarse:h-full pointer-coarse:px-3",
            shape === s ? PICKED : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          )}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
