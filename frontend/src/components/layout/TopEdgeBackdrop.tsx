import { cn } from "@/lib/utils";

/**
 * iOS and iPadOS blur the top of a home screen app unless a full-width fixed box with a solid
 * background sits there, and they lose track of one that is unmounted. So `AuthGate` keeps this
 * one element for the app's whole life, outside the sign-in page and both shells: it is the top
 * bar's colour behind a shell's bar, and the page's own colour where there is no bar.
 */
export function TopEdgeBackdrop({ inApp }: { inApp: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0",
        inApp
          ? "h-(--app-header-h) bg-[hsl(var(--sidebar))]"
          : "z-10 h-[max(env(safe-area-inset-top),0.75rem)] bg-background",
      )}
    />
  );
}
