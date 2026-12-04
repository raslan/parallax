import type { ConfirmOptions } from "@/hooks/useConfirm";
import { describeSelection } from "@/lib/format";

/** The one ask before images are quarantined. `clipNote` names the Live Photo clips going too. */
export function quarantineAsk(
  count: number,
  bytes: number,
  clipNote?: string | null,
): ConfirmOptions {
  const ask = `Quarantine ${describeSelection(count, "image", bytes)}?`;
  return {
    title: count === 1 ? "Quarantine image?" : "Quarantine images?",
    description: clipNote ? `${ask} ${clipNote} You can restore both from Quarantined.` : ask,
    confirmText: "Quarantine",
    destructive: true,
  };
}
