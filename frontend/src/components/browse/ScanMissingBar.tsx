import { Loader2, ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/useConfirm";

/**
 * "N files lack X": offered when the open folder holds files without a measurement the page's
 * tools use. Nothing runs until the owner confirms; the bar is gone when the count is zero.
 * `what` completes "lack ..." and "Measure ..."; `where` completes "in ...".
 */
export function ScanMissingBar({
  count,
  what,
  where,
  running,
  onScan,
}: {
  count: number;
  what: string;
  where: string;
  running: boolean;
  onScan: () => void | Promise<void>;
}) {
  const confirm = useConfirm();
  if (count === 0 && !running) return null;

  const noun = count === 1 ? "file" : "files";
  const ask = async () => {
    const ok = await confirm({
      title: `Measure ${count.toLocaleString()} ${noun}?`,
      description: `This reads ${count.toLocaleString()} ${noun} in ${where} to compute ${what}. It can take a while on a large folder, and runs in the background.`,
      confirmText: "Measure",
    });
    if (ok) await onScan();
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
    >
      <span>
        {running
          ? `Measuring ${what}…`
          : `${count.toLocaleString()} ${noun} ${count === 1 ? "lacks" : "lack"} ${what} in ${where}.`}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={running}
        onClick={() => void ask()}
      >
        {running ? (
          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
        ) : (
          <ScanSearch className="mr-2 h-3.5 w-3.5" aria-hidden />
        )}
        {running ? "Measuring" : "Measure"}
      </Button>
    </div>
  );
}
