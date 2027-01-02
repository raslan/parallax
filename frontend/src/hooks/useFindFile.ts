import { useMemo, useState } from "react";
import { searchByName } from "@/lib/fileRows";
import { stepFound, type Found } from "@/lib/findFile";
import type { VideoFile } from "@/types/file";

const matching = (files: VideoFile[], query: string) =>
  query.trim() ? searchByName(files, query).map((f) => f.id) : [];

/** Finds files by name in a list that stays whole; `reveal` scrolls to the one found. */
export function useFindFile(files: VideoFile[], reveal: (id: number) => void) {
  const [query, setQuery] = useState("");
  const [last, setLast] = useState<Found | null>(null);
  const matches = useMemo(() => matching(files, query), [files, query]);
  const at = last ? matches.indexOf(last.id) : -1;

  const go = (found: Found | null) => {
    setLast(found);
    if (found) reveal(found.id);
  };

  return {
    /** The file to mark. */
    foundId: at < 0 ? null : matches[at]!,
    clear: () => {
      setQuery("");
      setLast(null);
    },
    box: {
      query,
      count: matches.length,
      /** From 1; 0 when the last one found has left the list. */
      place: at + 1,
      onQuery: (text: string) => {
        setQuery(text);
        const found = matching(files, text);
        const still = last ? found.indexOf(last.id) : -1;
        go(last && still >= 0 ? { id: last.id, at: still } : stepFound(found, null, 1));
      },
      onStep: (by: 1 | -1) => go(stepFound(matches, last, by)),
    },
  };
}
