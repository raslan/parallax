import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  "button:not(:disabled), a[href], input:not(:disabled):not([type='hidden']), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

/** What can take focus inside `root`, in document order, skipping anything hidden. */
function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest("[hidden], [inert], [aria-hidden='true']"),
  );
}

/**
 * Keeps Tab and Shift+Tab inside a dialog while it is open, and calls `onEscape` when Escape is
 * pressed. The dialog element itself should take focus when it opens (`tabIndex={-1}`); from
 * there Shift+Tab wraps to the last control, and a Tab that starts outside the dialog comes
 * back in. `enabled: false` hands both keys to something stacked on top (a viewer over search).
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  { onEscape, enabled = true }: { onEscape?: () => void; enabled?: boolean } = {},
) {
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const dialog = ref.current;
      if (e.key === "Escape") {
        if (!e.defaultPrevented) escapeRef.current?.(); // a menu inside already used the key
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const items = focusables(dialog);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ref, enabled]);
}
