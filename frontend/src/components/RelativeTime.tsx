import { TapHint } from "@/components/TapHint";
import { Tip } from "@/components/Tip";
import { formatRelative, parseServerDate } from "@/lib/format";

/**
 * A timestamp shown as "2 days ago" with the exact date and time in a tooltip, or on a tap
 * where nothing hovers. Give it a server ISO string (`iso`) or Unix seconds (`unix`).
 */
export function RelativeTime({
  iso,
  unix,
  fallback = "Never",
  className,
  inControl = false,
}: {
  iso?: string | null;
  unix?: number | null;
  fallback?: string;
  className?: string;
  /** Inside a button or a clickable row, whose tap this must not take. */
  inControl?: boolean;
}) {
  const date = iso ? parseServerDate(iso) : unix != null ? new Date(unix * 1000) : null;
  if (!date || Number.isNaN(date.getTime())) return <span className={className}>{fallback}</span>;
  const time = (
    <time dateTime={date.toISOString()} className={className}>
      {formatRelative(date)}
    </time>
  );
  const exact = date.toLocaleString();
  // `Tip` brings its own provider, so this also works outside the app shell (tests, popovers).
  return inControl ? (
    <Tip label={exact}>{time}</Tip>
  ) : (
    <TapHint content={exact} tooltip>
      {time}
    </TapHint>
  );
}
