import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { useConfirm } from "@/hooks/useConfirm";

/**
 * While `when` is true, closing the tab and clicking a link in the app both ask first. The app
 * uses a plain BrowserRouter, which has no navigation blocker, so links are caught on click;
 * the browser's Back button is not.
 */
export function useLeaveGuard(when: boolean) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const ask = useRef(confirm);
  const go = useRef(navigate);
  useEffect(() => {
    ask.current = confirm;
    go.current = navigate;
  });
  useEffect(() => {
    if (!when) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (link.target === "_blank" || link.origin !== window.location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      const to = link.pathname + link.search + link.hash;
      void ask
        .current({
          title: "Discard your unsaved order?",
          description: "Leaving this page drops the changes you have not saved.",
          confirmText: "Discard and leave",
          destructive: true,
        })
        .then((ok) => ok && go.current(to));
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [when]);
}
