import { useEffect } from "react";
import { useScrollParent } from "@/hooks/useScrollParent";

/**
 * Callback ref for the page's root element: whenever `key` changes (a different folder opens),
 * or the root remounts after a loading state, the page's scroller jumps back to the top, so a
 * long virtualised list never lands mid-way.
 */
export function useScrollTopOnChange(key: string) {
  const [scroller, ref] = useScrollParent();
  useEffect(() => {
    scroller?.scrollTo?.({ top: 0 });
  }, [scroller, key]);
  return ref;
}
