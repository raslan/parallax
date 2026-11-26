import { useCallback, useState } from "react";

/** The live border-box height of an element in px (0 until it is measured or once it is empty). */
export function useElementHeight(): [number, (el: HTMLElement | null) => void] {
  const [height, setHeight] = useState(0);
  const [observer] = useState(() =>
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const box = entries[entries.length - 1]?.borderBoxSize?.[0];
          const target = entries[entries.length - 1]?.target as HTMLElement | undefined;
          setHeight(box ? box.blockSize : (target?.offsetHeight ?? 0));
        }),
  );
  const ref = useCallback(
    (el: HTMLElement | null) => {
      observer?.disconnect();
      if (el) {
        observer?.observe(el);
        setHeight(el.offsetHeight);
      } else setHeight(0);
    },
    [observer],
  );
  return [height, ref];
}
