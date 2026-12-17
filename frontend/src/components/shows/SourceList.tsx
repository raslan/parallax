import { useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { ChevronRight, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { ShowSource } from "@/types/shows";

const SEARCH_ABOVE = 5;

const seasonBadge = (s: ShowSource) =>
  s.season_rule === "uploader"
    ? "Seasons by uploader"
    : s.season_rule === "year"
      ? "Seasons by upload year"
      : s.season_rule === "cuts"
        ? "Seasons by cuts"
        : `Season ${s.season_number}`;

/** The sources of a show. Open on a desktop, folded away on a phone. */
export function SourceList({
  sources,
  onAdd,
  onEdit,
  onRemove,
}: {
  sources: ShowSource[];
  onAdd: () => void;
  onEdit: (source: ShowSource) => void;
  onRemove: (source: ShowSource) => void;
}) {
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(desktop);
  const [search, setSearch] = useState("");
  const [listRef] = useAutoAnimate<HTMLUListElement>();
  const needle = search.trim().toLowerCase();
  const shown = needle ? sources.filter((s) => s.title.toLowerCase().includes(needle)) : sources;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-3">
        <CollapsibleTrigger className="group flex min-w-0 items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground pointer-coarse:min-h-11">
          <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
          <span className="tabular-nums">Sources · {sources.length}</span>
        </CollapsibleTrigger>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 pointer-coarse:h-11"
          onClick={onAdd}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Add source
        </Button>
      </div>
      <CollapsibleContent className="mt-2 space-y-2">
        {sources.length > SEARCH_ABOVE && (
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="Search sources…"
            className="w-full sm:w-64"
          />
        )}
        {sources.length === 0 ? (
          <p className="rounded-md border border-dashed border-border bg-px-surface p-4 text-sm text-muted-foreground">
            No sources yet. Add a video, a channel or a playlist to fill this show.
          </p>
        ) : (
          <ul
            ref={listRef}
            className="divide-y divide-border/50 rounded-md border border-border bg-px-surface"
          >
            {shown.map((s) => (
              <li
                key={s.id}
                className="flex min-w-0 items-center gap-3 px-3 py-2.5 stacked:flex-wrap"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    <span className="text-muted-foreground">
                      {{ channel: "Channel", playlist: "Playlist", video: "Video" }[s.kind]}:{" "}
                    </span>
                    {s.title}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge variant="secondary" className="text-2xs">
                      {seasonBadge(s)}
                    </Badge>
                    {s.hold_for_review && (
                      <Badge variant="outline" className="text-2xs">
                        Held
                      </Badge>
                    )}
                    {s.include_shorts && (
                      <Badge variant="outline" className="text-2xs">
                        Shorts
                      </Badge>
                    )}
                    {s.include_live && (
                      <Badge variant="outline" className="text-2xs">
                        Live streams
                      </Badge>
                    )}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${s.title}`}
                  className="shrink-0 pointer-coarse:size-11"
                  onClick={() => onEdit(s)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Actions for ${s.title}`}
                      className="shrink-0 pointer-coarse:size-11"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive pointer-coarse:min-h-11"
                      onSelect={() => onRemove(s)}
                    >
                      Remove source
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}
        {needle && shown.length === 0 && (
          <p className="text-sm text-muted-foreground">No source matches that search.</p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
