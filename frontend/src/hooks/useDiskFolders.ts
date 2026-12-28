import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useDiskListings } from "@/hooks/useDiskListings";
import { useDiskStart } from "@/hooks/useDiskStart";
import { useDiskWalk } from "@/hooks/useDiskWalk";
import { getErrorMessage } from "@/lib/api/client";
import { diskListing, spelledPath } from "@/lib/diskListing";
import { isInside } from "@/lib/folderTree";
import { parentPath } from "@/lib/path";

const MEDIA = "/media";

const topFor = (path: string) => (isInside(MEDIA, path) ? MEDIA : path);

/** Where to begin: the start, or the root when the start is outside it. */
const beginIn = (root: string | undefined, start: string | undefined): string | null => {
  if (start === undefined) return null;
  return root === undefined || isInside(root, start) ? start : root;
};

/**
 * The server's folders for a picker: loaded as they are opened, from `/media` or the start down.
 * With a `root` the picker stays inside it and sees only the folders a scan reads.
 */
export function useDiskFolders(initialPath: string, root: string | undefined) {
  const client = useQueryClient();
  const scannedOnly = root !== undefined;
  const [moved, setMoved] = useState<{ top: string; value: string } | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [pathError, setPathError] = useState("");

  const { start, startError } = useDiskStart(initialPath, scannedOnly);
  const begin = beginIn(root, start);
  const value = moved?.value ?? begin;
  const top = moved?.top ?? root ?? topFor(begin ?? MEDIA);

  const wanted = [...new Set([...opened, ...(value === null ? [] : [top, value])])];
  const { folders, realPaths, failed } = useDiskListings(wanted, scannedOnly);
  const walk = useDiskWalk(top, scannedOnly);

  const real = value === null ? undefined : realPaths.get(value);
  const outside =
    root !== undefined && real !== undefined && !isInside(realPaths.get(root) ?? root, real);

  // Counts choices, so a typed path that opens late cannot undo a newer one.
  const choice = useRef(0);
  const choose = (next: { top: string; value: string }) => {
    choice.current += 1;
    setPathError("");
    setMoved(next);
  };

  const goTo = async (path: string) => {
    const mine = ++choice.current;
    setPathError("");
    try {
      const found = await client.fetchQuery(diskListing(path, scannedOnly));
      if (mine !== choice.current) return;
      const place = spelledPath(path, found);
      if (root !== undefined && !isInside(root, place)) {
        setPathError(`Pick a folder inside ${root}`);
        return;
      }
      setMoved({ top: isInside(top, place) ? top : topFor(place), value: place });
    } catch (e) {
      if (mine === choice.current) setPathError(getErrorMessage(e, "Cannot open folder"));
    }
  };

  const notice = [
    pathError,
    failed.get(value ?? ""),
    outside && `Pick a folder inside ${root}`,
    walk.broken && "The list is incomplete. Search again to retry.",
  ].find((text) => typeof text === "string" && text !== "");

  return {
    startError,
    value,
    /** What Select hands back: the chosen folder with links followed, once it may be chosen. */
    chosen: outside ? undefined : real,
    picker: {
      top,
      topName: top,
      folders,
      errors: failed,
      all: walk.paths,
      looking: walk.looking,
      notice: notice || undefined,
      onChange: (path: string) => choose({ top, value: path }),
      onOpen: (path: string) =>
        setOpened((prev) => (prev.has(path) ? prev : new Set([...prev, path]))),
      onSearch: walk.start,
      onPath: (path: string) => void goTo(path),
      onUp:
        root === undefined && top !== "/"
          ? () => choose({ top: parentPath(top), value: value ?? top })
          : undefined,
    },
  };
}
