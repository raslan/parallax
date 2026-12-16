import { RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MEDIA_KINDS } from "@/lib/libraryKinds";
import type { LibraryFolder } from "@/types/libraryFolder";

/** Folders that were removed but kept: Restore adds them back as they were, Delete for good forgets them. */
export function RemovedFolders({
  folders,
  onRestore,
  onForget,
}: {
  folders: LibraryFolder[];
  onRestore: (folder: LibraryFolder) => void;
  onForget: (folder: LibraryFolder) => void;
}) {
  if (folders.length === 0) return null;
  return (
    <section className="space-y-2" aria-label="Removed folders">
      <h3 className="text-sm font-medium">Removed</h3>
      <p className="text-xs text-muted-foreground">
        Kept in case you add them again. Their files are not in Parallax.
      </p>
      <ul className="space-y-2">
        {folders.map((f) => (
          <li key={f.id}>
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{f.name}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground" title={f.path}>
                    {f.path}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {MEDIA_KINDS.filter((k) => f.removed_kinds.includes(k.kind))
                      .map((k) => k.label)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex gap-2 pointer-coarse:*:h-11">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Restore ${f.name}`}
                    onClick={() => onRestore(f)}
                  >
                    <RotateCcw className="mr-2 h-4 w-4" />
                    Restore
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Delete ${f.name} for good`}
                    onClick={() => onForget(f)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete for good
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
