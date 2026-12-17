"use client";

import { useLayoutEffect } from "react";
import { THEME_STORAGE_KEY } from "@/lib/theme-storage";
import { DEFAULT_THEME, THEMES } from "@/lib/themes.generated";

/** Pins the page to OLED without touching storage, and puts the visitor's own theme back when it unmounts. */
export function FixedTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = "oled";
    root.classList.add("ob-page");
    return () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(THEME_STORAGE_KEY);
      } catch {
        // storage can be unavailable; the default theme is the fallback
      }
      root.dataset.theme = THEMES.some((t) => t.id === saved) ? saved! : DEFAULT_THEME;
      root.classList.remove("ob-page");
    };
  }, []);
  return null;
}
