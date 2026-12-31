import { formatDuration } from "@/lib/format";
import { trimmedLength } from "@/lib/toolboxTrim";
import { cn } from "@/lib/utils";

type Props = { duration: number | null; start: number; end: number };

function preview({ duration, start, end }: Props) {
  const left = trimmedLength(duration, start, end);
  if (left === null) return null;
  return left === "too-short"
    ? { text: "Shorter than the trim", tone: "text-red-400" }
    : {
        text: `${formatDuration(duration)} → ${formatDuration(left)}`,
        tone: null,
      };
}

/** What the trim would make of one file, on its card. */
export function TrimBadge(props: Props) {
  const said = preview(props);
  if (!said) return null;
  return (
    <span
      className={cn(
        "rounded bg-black/70 px-1.5 py-0.5 font-mono text-3xs font-semibold",
        said.tone ?? "text-white",
      )}
    >
      {said.text}
    </span>
  );
}

/** The same at the end of a list row. As wide as a job's state, which takes its place. */
export function TrimCell(props: Props) {
  const said = preview(props);
  return (
    <span
      className={cn(
        "w-43 shrink-0 text-right font-mono text-xs tabular-nums stacked:w-auto",
        said?.tone ?? "text-muted-foreground",
      )}
    >
      {said?.text}
    </span>
  );
}
