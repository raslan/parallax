import { useState } from "react";

const KEY = "parallax-sidebar-collapsed";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Whether the desktop sidebar shows icons only, remembered in this browser. */
export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(read);
  return [
    collapsed,
    (next) => {
      setCollapsed(next);
      try {
        localStorage.setItem(KEY, next ? "1" : "0");
      } catch {
        // storage unavailable: it lasts for this visit only
      }
    },
  ];
}
