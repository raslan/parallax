import { useEffect, type RefObject } from "react";
import { useFocusTrap } from "@/hooks/useFocusTrap";

/**
 * What every modal viewer does with the keyboard: Tab stays inside, Escape closes, focus moves into
 * the dialog when it opens (unless something inside, such as the player, already took it) and goes
 * back to what opened it when it closes. The dialog element needs `tabIndex={-1}`.
 */
export function useModalFocus(
  ref: RefObject<HTMLElement | null>,
  { onEscape }: { onEscape: () => void },
) {
  useFocusTrap(ref, { onEscape });
  useEffect(() => {
    const opener = document.activeElement;
    const dialog = ref.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [ref]);
}
