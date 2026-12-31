import { formatDuration } from "@/lib/format";
import type { SplicePreflight } from "@/types/splice";

/** Splice's steps, each with what it holds so far. */
export function spliceSteps({
  count,
  seconds,
  verdict,
  output,
}: {
  count: number;
  /** The files' total length; null when one is unknown. */
  seconds: number | null;
  verdict: SplicePreflight["verdict"] | null;
  /** The merged file's name. */
  output: string | null;
}): { name: string; note?: string }[] {
  const files = `${count.toLocaleString()} file${count === 1 ? "" : "s"}`;
  return [
    {
      name: "Pick",
      note: count === 0 ? undefined : seconds ? `${files}, ${formatDuration(seconds)}` : files,
    },
    {
      name: "Arrange",
      note: verdict ? { copy: "No re-encode", reencode: "Re-encode" }[verdict] : undefined,
    },
    { name: "Options", note: output ?? undefined },
  ];
}
