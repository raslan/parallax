/**
 * iOS and iPadOS draw a blur over the top of a home screen app unless a full-width fixed box with
 * a solid background sits there. A bar that each shell renders is swapped out when the shell
 * changes, and the system stops seeing it, so one box outside both shells sits under their bars.
 */
export function TopEdgeBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 h-(--app-header-h) bg-[hsl(var(--sidebar))]"
    />
  );
}
