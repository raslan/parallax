import { useCallback, useEffect, useMemo, useState } from "react";
import type { useSelection } from "@/hooks/useSelection";

const TYPING = "input, textarea, select, [contenteditable='true']";
const ON_TOP = "[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']";

/**
 * Whether a click on a file selects it. The mode starts by itself with the first pick (a tick, a
 * drag, a long press) and ends with Escape or `stop`, which also clear the picks. `always` is for
 * a page where picking is all there is to do.
 */
export function useSelectMode(
  selection: Pick<
    ReturnType<typeof useSelection<number>>,
    "toggle" | "selectAll" | "selectNone" | "marqueeProps"
  >,
  { always = false }: { always?: boolean } = {},
) {
  const { toggle: toggleOne, selectAll, selectNone, marqueeProps: drag } = selection;
  const [on, setOn] = useState(false);
  const selecting = always || on;

  const start = useCallback(() => setOn(true), []);
  const stop = useCallback(() => {
    setOn(false);
    selectNone();
  }, [selectNone]);
  const toggle = useCallback(
    (id: number) => {
      setOn(true);
      toggleOne(id);
    },
    [toggleOne],
  );
  /** Select exactly these. */
  const pick = useCallback(
    (ids: number[]) => {
      setOn(true);
      selectAll(ids);
    },
    [selectAll],
  );
  const marqueeProps = useMemo(
    () => ({
      ...drag,
      onMarqueeStart: (additive: boolean) => {
        setOn(true);
        drag.onMarqueeStart(additive);
      },
    }),
    [drag],
  );

  useEffect(() => {
    if (!on || always) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest(TYPING)) return;
      if (document.querySelector(ON_TOP)) return;
      stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [on, always, stop]);

  return { selecting, start, stop, toggle, pick, marqueeProps };
}
