import { useCallback, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { readPlace, subscribePlace, withPlace } from "@/lib/place";

/**
 * Turns a page's address into one that keeps the open library and folder. The page already open
 * keeps its bare address, so choosing it again goes back to its start.
 */
export function usePlaceLink(): (to: string) => string {
  const { pathname } = useLocation();
  const place = useSyncExternalStore(subscribePlace, readPlace);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `withPlace` reads the store `place` is
  return useCallback((to: string) => (to === pathname ? to : withPlace(to)), [pathname, place]);
}
