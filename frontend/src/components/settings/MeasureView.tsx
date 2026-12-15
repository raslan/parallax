import { useMemo, useState } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react";
import { MeasurePanel } from "@/components/settings/MeasurePanel";
import { MeasureTree } from "@/components/settings/MeasureTree";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCoverageActions } from "@/hooks/useCoverageActions";
import { api, qk } from "@/lib/api";
import { buildFolderTree, COVERAGE, topmostFolders } from "@/lib/coverage";
import type { CatalogueRow } from "@/types/catalogue";
import type { LibraryFolder } from "@/types/libraryFolder";

// Module level so the answer is only rebuilt when a catalogue changes.
function combine(results: UseQueryResult<CatalogueRow[]>[]) {
  return {
    data: { rows: results.map((r) => r.data ?? []), loading: results.map((r) => r.isLoading) },
    loading: results.some((r) => r.isLoading),
  };
}

/**
 * A page inside Settings → Libraries: pick folders from a tree, see what each has computed, and
 * compute or delete it for exactly that choice. Shared audio is not here: Duplicates runs it.
 */
export function MeasureView({ folder, onBack }: { folder: LibraryFolder; onBack: () => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const actions = useCoverageActions(folder.id);
  const libraries = useMemo(
    () => folder.libraries.filter((l) => COVERAGE[l.kind].length > 0),
    [folder.libraries],
  );
  const { data, loading } = useQueries({
    queries: libraries.map((l) => ({
      queryKey: qk.catalogue(folder.id, l.kind),
      queryFn: () => api.getCatalogue(folder.id, l.kind),
    })),
    combine,
  });
  const kinds = libraries.map((l, i) => ({
    kind: l.kind,
    libraryId: l.id,
    rows: data.rows[i] ?? [],
    loading: data.loading[i] ?? false,
  }));
  const tree = useMemo(
    () => buildFolderTree(Object.fromEntries(libraries.map((l, i) => [l.kind, data.rows[i]]))),
    [libraries, data.rows],
  );
  const chosen = topmostFolders(ticked);

  const toggle = (path: string) =>
    setTicked((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]));

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Button type="button" variant="ghost" size="sm" className="-ml-2.5" onClick={onBack}>
          <ArrowLeft className="mr-1.5 size-4" />
          Libraries
        </Button>
        <h2 className="text-lg font-semibold">What is computed in {folder.name}</h2>
        <p className="text-sm text-muted-foreground">
          Tick the folders to work on, or none for the whole library. A ticked folder takes what is
          below it along.
        </p>
      </div>

      {libraries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing to compute here. Shared audio is found from Audio, Duplicates.
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card className="order-2 lg:order-1">
            <CardContent className="space-y-3 p-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-3">
                <div className="relative min-w-40 grow">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Find a folder"
                    aria-label="Find a folder"
                    className="pl-8 pointer-coarse:h-11"
                  />
                </div>
                <label className="flex cursor-pointer select-none items-center gap-2 text-sm">
                  <Checkbox
                    checked={onlyMissing}
                    onCheckedChange={(c) => setOnlyMissing(c === true)}
                  />
                  Only folders with something missing
                </label>
              </div>
              {loading ? (
                <div className="space-y-2 p-3">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-5/6" />
                  <Skeleton className="h-6 w-2/3" />
                </div>
              ) : tree.children.length === 0 ? (
                <p className="px-3 pb-6 text-center text-sm text-muted-foreground">
                  No subfolders. Everything sits in the library folder itself.
                </p>
              ) : (
                <div className="max-h-[32rem] overflow-y-auto pb-2">
                  <MeasureTree
                    root={tree}
                    selected={new Set(chosen)}
                    search={search}
                    onlyMissing={onlyMissing}
                    onToggle={toggle}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="order-1 lg:sticky lg:top-4 lg:order-2">
            <CardContent className="py-4">
              <MeasurePanel
                kinds={kinds}
                folders={chosen}
                actions={actions}
                onUntick={(p) => setTicked((prev) => prev.filter((x) => x !== p))}
                onClear={() => setTicked([])}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
