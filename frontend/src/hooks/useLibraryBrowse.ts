import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { cleanFolder, nearestFolder, type Scope } from "@/lib/libraryScope";
import { rememberFolder } from "@/lib/place";
import type { CatalogueKind } from "@/types/catalogue";

const SCOPES: readonly Scope[] = ["all", "recurse", "folder"];
const DEFAULT_SCOPE: Scope = "folder";

const scopeKey = (kind: CatalogueKind) => `parallax-browse-scope:${kind}`;

function readScope(kind: CatalogueKind): Scope {
  try {
    const stored = localStorage.getItem(scopeKey(kind));
    return SCOPES.find((s) => s === stored) ?? DEFAULT_SCOPE;
  } catch {
    return DEFAULT_SCOPE;
  }
}

/**
 * Browse state for one page of the library shell. The open library (a library folder's id) and
 * folder live in the URL (`?lib=`, `?path=`, relative to the library root) so Back and Forward walk
 * them; the scope is remembered per section in localStorage. `folderIds` are the library folders that
 * hold this page's kind (undefined while loading); a single one opens straight in.
 */
export function useLibraryBrowse(kind: CatalogueKind, folderIds: number[] | undefined) {
  const [params, setParams] = useSearchParams();
  const [scope, setScopeState] = useState<Scope>(() => readScope(kind));

  const lib = params.get("lib");
  const wanted = Number(lib);
  const library =
    folderIds === undefined
      ? null
      : folderIds.length === 1
        ? (folderIds[0] ?? null)
        : (folderIds.find((id) => id === wanted) ?? null);
  // The address names a library this section does not have, so its folder means nothing here.
  const elsewhere = lib !== null && folderIds !== undefined && library !== wanted;
  const folder = library === null || elsewhere ? "" : cleanFolder(params.get("path") ?? "");

  const catalogue = useQuery({
    queryKey: qk.catalogue(library ?? 0, kind),
    queryFn: () => api.getCatalogue(library ?? 0, kind),
    enabled: library !== null,
  });

  const go = useCallback(
    (change: (next: URLSearchParams) => void, replace: boolean) => {
      const next = new URLSearchParams(params);
      change(next);
      setParams(next, { replace });
    },
    [params, setParams],
  );

  const setScope = useCallback(
    (next: Scope) => {
      setScopeState(next);
      try {
        localStorage.setItem(scopeKey(kind), next);
      } catch {
        // storage unavailable: the choice lasts for this visit only
      }
    },
    [kind],
  );

  const openFolder = useCallback(
    (path: string) => {
      go((next) => {
        const clean = cleanFolder(path);
        if (clean) next.set("path", clean);
        else next.delete("path");
      }, false);
    },
    [go],
  );

  const openLibrary = useCallback(
    (id: number | null) => {
      go((next) => {
        if (id === null) next.delete("lib");
        else next.set("lib", String(id));
        next.delete("path");
      }, false);
    },
    [go],
  );

  // A folder deleted or emptied since it was opened: move up by replacing the entry, so Back
  // never returns to it.
  const rows = catalogue.data;
  const fellBackTo = useRef<string | null>(null);
  useEffect(() => {
    if (!rows || !folder) return;
    const alive = nearestFolder(rows, folder);
    if (alive === folder) return;
    fellBackTo.current = alive;
    go((next) => {
      if (alive) next.set("path", alive);
      else next.delete("path");
    }, true);
  }, [rows, folder, go]);

  // The other pages open what the user opened, not where this section had to fall back to.
  const settled = library === null || (!!rows && nearestFolder(rows, folder) === folder);
  useEffect(() => {
    if (folderIds === undefined || elsewhere || !settled) return;
    if (fellBackTo.current === folder) return;
    fellBackTo.current = null;
    rememberFolder(library, folder);
  }, [folderIds, elsewhere, settled, library, folder]);

  return { library, folder, scope, setScope, openFolder, openLibrary, catalogue };
}
