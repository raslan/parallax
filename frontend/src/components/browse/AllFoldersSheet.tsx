import { useState } from "react";
import { Link, type To } from "react-router";
import { Folder } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { FitSheetContent } from "@/components/FitSheetContent";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { searchNames } from "@/lib/fileRows";
import { formatSize } from "@/lib/format";
import type { FolderNodeInfo } from "@/types/organize";

/** Every folder of a long list, on a phone: names to scan or search, one tap to open. */
export function AllFoldersSheet({
  open,
  onOpenChange,
  folders,
  linkTo,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  folders: FolderNodeInfo[];
  linkTo: (path: string) => To;
}) {
  const [search, setSearch] = useState("");
  const shown = searchNames(folders, search, (f) => f.name);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <FitSheetContent
        side="bottom"
        className="flex h-[85dvh] flex-col gap-3 rounded-t-xl"
        // Focusing the search box would raise the keyboard over the list, unasked.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>All {folders.length.toLocaleString()} folders</SheetTitle>
          <SheetDescription className="sr-only">Search the folders and open one.</SheetDescription>
        </SheetHeader>
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder="Find a folder…"
          className="w-full"
        />
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {shown.map((f) => (
            <li key={f.path}>
              <Link
                to={linkTo(f.path)}
                onClick={() => onOpenChange(false)}
                className="flex min-h-12 items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-hidden"
              >
                <Folder className="h-4 w-4 shrink-0 text-primary/80" />
                <span className="min-w-0 flex-1 text-sm wrap-anywhere">{f.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {f.total.files.toLocaleString()} · {formatSize(f.total.bytes)}
                </span>
              </Link>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="px-2 py-3 text-sm text-muted-foreground">No folder has that name.</li>
          )}
        </ul>
      </FitSheetContent>
    </Sheet>
  );
}
