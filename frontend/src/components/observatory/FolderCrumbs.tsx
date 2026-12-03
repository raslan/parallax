import { cn } from "@/lib/utils";
import type { ObsBreadcrumb } from "@/types/observatory";

/** The ancestors of the open folder, each a way back to it. A long name is cut off, not spilled. */
export function FolderCrumbs({
  crumbs,
  onNavigate,
  className,
}: {
  /** Ancestors only, outermost first: the open folder itself is the page's title. */
  crumbs: ObsBreadcrumb[];
  onNavigate: (relPath: string) => void;
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={cn("flex flex-wrap gap-x-1 text-xs", className)}>
      {crumbs.map((c) => (
        <span key={c.relPath} className="flex min-w-0 gap-1">
          <button
            type="button"
            // The inner span truncates: a button that clips would also clip its touch target.
            className="touch-target min-w-0 rounded-sm hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onNavigate(c.relPath)}
          >
            <span className="block truncate">{c.name}</span>
          </button>
          <span aria-hidden>/</span>
        </span>
      ))}
    </nav>
  );
}
