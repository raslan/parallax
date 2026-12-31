import { Hammer, Loader2 } from "lucide-react";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";

const NO_FIX = "Pick at least one fix";

function label(count: number, queued: boolean): string {
  if (count === 0) return "Fix";
  const n = count.toLocaleString();
  return queued ? `Add ${n} to queue` : `Fix ${n} file${count === 1 ? "" : "s"}`;
}

/** The Toolbox pages' action. */
export function FixButton({
  count,
  hasFix,
  starting,
  queued,
  onClick,
}: {
  count: number;
  hasFix: boolean;
  starting: boolean;
  queued: boolean;
  onClick: () => void;
}) {
  return (
    <TapHint content={hasFix ? undefined : NO_FIX}>
      <Button
        size="sm"
        onClick={onClick}
        disabled={count === 0 || !hasFix || starting}
        title={hasFix ? undefined : NO_FIX}
        // The greyed look is repeated here: on touch `TapHint` wraps the button, out of the
        // row's reach. Its title shows only with pointer events back, but on touch those would
        // take the tap from `TapHint`.
        className="pointer-coarse:h-11 not-touch:disabled:pointer-events-auto disabled:border disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
      >
        {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Hammer className="h-4 w-4" />}
        {label(count, queued)}
      </Button>
    </TapHint>
  );
}
