import { createContext, useCallback, useContext, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { observatoryHref, SETTINGS_PATH } from "@/lib/observatoryRoutes";
import type { ObsRoot } from "@/types/observatory";
import { observatoryTab } from "@/components/observatory/observatory-nav";
import { useRoots } from "./useRoots";

const STORAGE_KEY = "parallax-observatory-root";
const NOTICE_KEY = "obsRootNotice";
const NO_ROOTS: ObsRoot[] = [];

export interface CurrentRoot {
  /** The library every Observatory request and link names; null until the list is known, and with none. */
  rootId: number | null;
  root: ObsRoot | null;
  roots: ObsRoot[];
  isLoading: boolean;
  /** The libraries could not be read. */
  error: Error | null;
  refetch: () => void;
  /** Set when the library the URL or this device asked for is gone and the first one is shown. */
  notice: string | null;
  /** Make this the current library: remember it and open the same page type in it. */
  select: (id: number) => void;
}

export const CurrentRootContext = createContext<CurrentRoot | null>(null);

export function useCurrentRoot(): CurrentRoot {
  const value = useContext(CurrentRootContext);
  if (value === null) throw new Error("useCurrentRoot needs a CurrentRootProvider");
  return value;
}

function parseId(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  return Number(raw);
}

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Forget the saved library (it was removed and none is left to take its place). */
export function clear() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Blocked storage: nothing was remembered anyway.
  }
}

/** Remember the library on this device (no navigation). */
export function save(id: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    // Private mode or blocked storage: the choice just is not remembered.
  }
}

/**
 * The current library: `?root=` in the URL, else the choice saved on this device, else the first
 * library. One that is not a live library falls back to the first with a notice, and its `?path=`
 * is dropped. Once libraries are known the URL always carries `root` (replaced, not pushed), except
 * on the settings page, which is not scoped to a library. Used by `CurrentRootProvider` only.
 */
export function useCurrentRootState(): CurrentRoot {
  const { data, isPending, error, refetch } = useRoots();
  const roots = data ?? NO_ROOTS;
  const [params, setParams] = useSearchParams();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();

  const urlRoot = parseId(params.get("root"));
  const wanted = urlRoot ?? parseId(readSaved());
  const root = roots.find((r) => r.id === wanted) ?? roots[0] ?? null;
  const rootId = root?.id ?? null;
  const stale = root !== null && wanted !== null && root.id !== wanted;
  const message = root === null ? null : `That library is no longer there. Showing ${root.name}.`;
  const kept = (state as Record<string, unknown> | null)?.[NOTICE_KEY];

  const onSettings = pathname === SETTINGS_PATH;
  useEffect(() => {
    if (rootId === null || onSettings || urlRoot === rootId) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("root", String(rootId));
        if (stale) for (const key of ["path", "open", "focus"]) next.delete(key);
        return next;
      },
      { replace: true, state: stale ? { [NOTICE_KEY]: message } : undefined },
    );
  }, [rootId, onSettings, urlRoot, stale, message, setParams]);

  const section = observatoryTab(pathname) === "audio" ? "audio" : "library";
  const select = useCallback(
    (id: number) => {
      save(id);
      void navigate(observatoryHref(id, section));
    },
    [navigate, section],
  );

  return {
    rootId,
    root,
    roots,
    isLoading: isPending,
    error: error ?? null,
    refetch: () => void refetch(),
    notice: typeof kept === "string" ? kept : stale ? message : null,
    select,
  };
}
