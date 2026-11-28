import { useEffect } from "react";
import { useSearchParams } from "react-router";

/** How long the highlight stays before `?focus=` is dropped from the URL. */
const FOCUS_MS = 2200;

/**
 * The entry a link asked the page to show (`?focus=<relPath>`), read from the URL in render;
 * null until it is among `shown`. From then the param is dropped by replacement after a moment,
 * so back and forward never re-trigger the scroll and highlight. Once the page has `loaded` and
 * the entry is still not there (gone, or hidden by a filter) the param is dropped at once.
 */
export function useFocusEntry(shown: { id: string }[], loaded: boolean): string | null {
  const [params, setParams] = useSearchParams();
  const asked = params.get("focus");
  const found = asked !== null && shown.some((s) => s.id === asked);
  const focus = found ? asked : null;
  const stale = asked !== null && !found && loaded;

  useEffect(() => {
    if (asked === null || !(found || stale)) return;
    const t = setTimeout(
      () => {
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("focus");
            return next;
          },
          { replace: true },
        );
      },
      found ? FOCUS_MS : 0,
    );
    return () => clearTimeout(t);
  }, [asked, found, stale, setParams]);

  return focus;
}
