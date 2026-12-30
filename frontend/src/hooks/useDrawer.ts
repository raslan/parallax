import { useState } from "react";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/** The narrowest window where the settings can stand beside the files. */
const ROOM_BESIDE = "(min-width: 1200px)";

type Kept = { closed: boolean; wide: boolean; sections: string[] };

function read(key: string, sections: string[]): Kept {
  const fresh: Kept = { closed: false, wide: false, sections };
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Kept> | null;
    return {
      closed: kept?.closed === true,
      wide: kept?.wide === true,
      sections: Array.isArray(kept?.sections) ? kept.sections : sections,
    };
  } catch {
    return fresh;
  }
}

/**
 * A page's settings drawer. Beside the files (`docked`) it starts open and the page remembers
 * whether it was closed; where there is no room it lies over them and always starts closed. Its
 * width and open sections are remembered too.
 */
export function useDrawer(pageKey: string, defaultSections: string[]) {
  const key = `parallax-drawer:${pageKey}`;
  const [kept, setKept] = useState(() => read(key, defaultSections));
  const [over, setOver] = useState(false);
  const wideWindow = useMediaQuery(ROOM_BESIDE);
  const docked = useIsDesktop() && wideWindow;

  const keep = (patch: Partial<Kept>) => {
    const next = { ...kept, ...patch };
    setKept(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // storage unavailable: it lasts for this visit only
    }
  };

  return {
    docked,
    open: docked ? !kept.closed : over,
    setOpen: (open: boolean) => (docked ? keep({ closed: !open }) : setOver(open)),
    wide: kept.wide,
    setWide: (wide: boolean) => keep({ wide }),
    sections: {
      isOpen: (id: string) => kept.sections.includes(id),
      setOpen: (id: string, open: boolean) =>
        keep({
          sections: open ? [...kept.sections, id] : kept.sections.filter((s) => s !== id),
        }),
    },
  };
}
