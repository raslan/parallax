import { useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * Wide enough for the desktop layout, and not a short touch screen (a phone on its side keeps
 * the phone layout). `index.css` defines the `md:` variant as this same query, so what CSS shows
 * and what React renders cannot disagree; `useIsDesktop.test.ts` holds them together.
 */
export const DESKTOP_QUERY =
  "(min-width: 768px) and (min-height: 501px), (min-width: 768px) and (pointer: fine)";

export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_QUERY);
}
