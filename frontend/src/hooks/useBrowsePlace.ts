import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { useKeepScroll } from "@/hooks/useKeepScroll";
import type { useShellFiles } from "@/hooks/useShellFiles";

/**
 * What follows the open folder on a browse page: how far down it was scrolled, and the name box,
 * which finds the folder to open and so starts empty inside it.
 */
export function useBrowsePlace(
  { folders, browse, view }: Pick<ReturnType<typeof useShellFiles>, "folders" | "browse" | "view">,
  scroller: HTMLElement | null,
  onSearch: (v: string) => void,
) {
  const { pathname } = useLocation();
  // Unknown until the libraries are in, which is not the same as standing on their list.
  const place = folders ? `${browse.library}|${browse.folder}` : null;
  const drawn = place !== null && (view !== undefined || browse.library === null);
  useKeepScroll(scroller, drawn ? `${pathname}|${place}|${browse.scope}` : null);

  const searchedIn = useRef<string | null>(null);
  useEffect(() => {
    if (place === null || searchedIn.current === place) return;
    const arrived = searchedIn.current === null;
    searchedIn.current = place;
    if (!arrived) onSearch("");
  }, [place, onSearch]);
}
