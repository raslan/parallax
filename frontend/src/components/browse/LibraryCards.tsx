import { Link, type To } from "react-router";
import { Library } from "lucide-react";

export interface LibraryCardItem {
  /** The library folder's id. */
  id: number;
  name: string;
  path: string;
  files: number;
}

/**
 * One card per library folder, shown when a page has several. Each card is one link to the
 * library (`linkTo(id)`), so there is nothing else to click inside it.
 */
export function LibraryCards({
  libraries,
  linkTo,
}: {
  libraries: LibraryCardItem[];
  linkTo: (id: number) => To;
}) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
      {libraries.map((l) => (
        <li key={l.id}>
          <Link
            to={linkTo(l.id)}
            draggable={false}
            className="block h-full rounded-lg border bg-px-elevated p-3 text-left transition-[transform,border-color] duration-150 ease-out hover:-translate-y-0.5 hover:border-primary/50 focus-visible:-translate-y-0.5 focus-visible:border-primary/60 focus-visible:outline-hidden"
          >
            <article className="flex h-full flex-col gap-2">
              <h3 className="flex items-start gap-2 text-sm font-medium leading-snug">
                <Library className="mt-0.5 h-4 w-4 shrink-0 text-primary/80" aria-hidden />
                <span className="min-w-0 wrap-anywhere">{l.name}</span>
              </h3>
              <p className="truncate font-mono text-xs text-muted-foreground" title={l.path}>
                {l.path}
              </p>
              <p className="mt-auto font-mono text-xs tabular-nums">
                {l.files.toLocaleString()}
                <span className="ml-1 text-muted-foreground">
                  {l.files === 1 ? "file" : "files"}
                </span>
              </p>
            </article>
          </Link>
        </li>
      ))}
    </ul>
  );
}
