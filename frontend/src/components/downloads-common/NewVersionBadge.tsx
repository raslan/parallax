/** Sits beside an Update button when the server has seen a newer version. */
export function NewVersionBadge() {
  return (
    <span className="rounded bg-primary/15 px-1.5 py-0.5 text-3xs font-medium text-primary whitespace-nowrap">
      New version available
    </span>
  );
}
