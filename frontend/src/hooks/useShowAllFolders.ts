import { useState } from "react";

// For the visit only: a long folder list is folded again the next time the app opens.
const opened = new Set<string>();

/** Whether the folder cards of one open folder (`key`) are all shown, remembered while away. */
export function useShowAllFolders(key: string): [boolean, (all: boolean) => void] {
  const [, redraw] = useState(0);
  return [
    opened.has(key),
    (all) => {
      if (all) opened.add(key);
      else opened.delete(key);
      redraw((n) => n + 1);
    },
  ];
}
