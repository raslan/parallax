import { useSyncExternalStore } from "react";

const KEY = "parallax-sidebar-collapsed";
const listeners = new Set<() => void>();
let current: boolean | null = null;

function read(): boolean {
  if (current === null) {
    try {
      current = localStorage.getItem(KEY) === "1";
    } catch {
      current = false;
    }
  }
  return current;
}

export function setSidebarCollapsed(collapsed: boolean): void {
  current = collapsed;
  try {
    localStorage.setItem(KEY, collapsed ? "1" : "0");
  } catch {
    // storage unavailable: it lasts for this visit only
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the desktop sidebar shows icons only, remembered in this browser. */
export const useSidebarCollapsed = (): boolean => useSyncExternalStore(subscribe, read);
