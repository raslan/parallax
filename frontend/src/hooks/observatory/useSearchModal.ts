import { useCallback, useEffect, useState } from "react";

const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

/**
 * Whether the search modal is open, and the `/` shortcut that opens it. `/` is ignored while
 * typing, with a modifier held, or while any other dialog is open (Parallax's own command
 * palette keeps its own key; this never uses it).
 */
export function useSearchModal() {
  const [open, setOpen] = useState(false);
  const openSearch = useCallback(() => setOpen(true), []);
  const closeSearch = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof HTMLElement && t.closest(TYPING)) return;
      if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return { open, openSearch, closeSearch };
}
