import { useEffect } from "react";
import { useSearchParams } from "react-router";

/** How long the highlight stays before `?focus=` is dropped from the URL. */
const FOCUS_MS = 2200;

/**
 * The entry a link asked the page to show (`?focus=<relPath>`), read from the URL in render;
 * null until it is among `shown`. From then the param is dropped by replacement after a moment,
 * so back and forward never re-trigger the scroll and highlight.
 */
export function useFocusEntry(shown: { id: string }[]): string | null {
  const [params, setParams] = useSearchParams();
  const asked = params.get("focus");
  const ready = asked !== null && shown.some((s) => s.id === asked);
  const focus = ready ? asked : null;

  useEffect(() => {
    if (focus === null) return;
    const t = setTimeout(() => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("focus");
          return next;
        },
        { replace: true },
      );
    }, FOCUS_MS);
    return () => clearTimeout(t);
  }, [focus, setParams]);

  return focus;
}
