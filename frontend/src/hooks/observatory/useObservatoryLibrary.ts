import { useMemo } from "react";
import { skipToken, useQueries, useQuery } from "@tanstack/react-query";
import { api, observatoryApi, qk } from "@/lib/api";
import { buildLibrary, type ObsLibrary } from "@/lib/observatoryCatalogue";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";
import type { ObsUserData } from "@/types/observatory";
import { useRoots } from "./useRoots";

const KINDS: CatalogueKind[] = ["video", "image", "audio"];
const NO_ROWS: CatalogueRow[] = [];

/** What a screen of Observatory gets back for one view: pending, failed, or the view itself. */
export type ObsView<T> =
  | {
      isPending: true;
      isError: false;
      isSuccess: false;
      data: undefined;
      error: null;
      refetch: () => void;
    }
  | {
      isPending: false;
      isError: true;
      isSuccess: false;
      data: undefined;
      error: Error;
      refetch: () => void;
    }
  | {
      isPending: false;
      isError: false;
      isSuccess: true;
      data: T;
      error: null;
      refetch: () => void;
    };

const combine = (results: { data?: CatalogueRow[] }[]) => results.map((r) => r.data);

/**
 * One library's files and your choices, joined: the one source of every Observatory view. The rows
 * are the shared catalogue's (kept current by the file watcher), the choices come from
 * `GET /observatory/data`. Idle while no library is chosen.
 */
export function useObservatoryLibrary(rootId: number | null) {
  const roots = useRoots();
  const root = roots.data?.find((r) => r.id === rootId) ?? null;
  const kinds = KINDS.filter((k) => root?.libraries.some((l) => l.kind === k));
  const queries = useQueries({
    queries: KINDS.map((kind) => ({
      queryKey: qk.catalogue(rootId ?? 0, kind),
      queryFn:
        rootId !== null && kinds.includes(kind) ? () => api.getCatalogue(rootId, kind) : skipToken,
    })),
    combine: (results) => ({
      lists: combine(results),
      pending: results.some((r) => r.isPending && r.fetchStatus !== "idle"),
      error: results.find((r) => r.error)?.error ?? null,
      refetch: () => results.forEach((r) => void r.refetch()),
    }),
  });
  const data = useQuery({
    queryKey: qk.observatory.data(rootId),
    queryFn: rootId === null ? skipToken : () => observatoryApi.data(rootId),
  });

  const { lists } = queries;
  const library = useMemo<ObsLibrary | null>(() => {
    if (root === null || data.data === undefined || queries.pending) return null;
    const has = (kind: (typeof KINDS)[number]) => root.libraries.some((l) => l.kind === kind);
    return buildLibrary(
      KINDS.flatMap((kind, i) => (has(kind) ? (lists[i] ?? NO_ROWS) : NO_ROWS)),
      data.data,
    );
  }, [root, data.data, lists, queries.pending]);

  return {
    library,
    root,
    userData: data.data as ObsUserData | undefined,
    isPending: roots.isPending || data.isPending || queries.pending,
    error: (queries.error ?? data.error ?? roots.error) as Error | null,
    refetch: () => {
      queries.refetch();
      void data.refetch();
    },
  };
}

/** A view built from the joined library: pending until the library is read, an error if it failed. */
export function asView<T>(
  lib: Pick<ReturnType<typeof useObservatoryLibrary>, "error" | "refetch">,
  data: T | undefined,
  notFound?: string,
): ObsView<T> {
  const { refetch } = lib;
  const error = lib.error ?? (notFound ? new Error(`404: ${notFound}`) : null);
  if (error)
    return { isPending: false, isError: true, isSuccess: false, data: undefined, error, refetch };
  if (data === undefined)
    return {
      isPending: true,
      isError: false,
      isSuccess: false,
      data: undefined,
      error: null,
      refetch,
    };
  return { isPending: false, isError: false, isSuccess: true, data, error: null, refetch };
}
