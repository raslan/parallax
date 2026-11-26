import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useObservatorySearch } from "@/hooks/observatory/useObservatorySearch";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { ObsEntry } from "@/types/observatory";
import { folderHref } from "@/lib/observatoryRoutes";
import { SearchModal } from "./SearchModal";

const DEBOUNCE_MS = 250;

/** Wires the search modal to the query, the shared audio player and the router. */
export function SearchModalContainer({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const settled = useDebouncedValue(typed, DEBOUNCE_MS);
  const search = useObservatorySearch(settled);
  const navigate = useNavigate();
  const player = useAudioPlayer();
  const { current, playing, toggle, playQueue } = player;

  // Explicit: typing that has not settled, or a settled query still waiting for its first answer.
  const pending = typed !== "" && (settled !== typed || search.isPending);

  const playAudio = useCallback(
    (entry: ObsEntry, queue: ObsEntry[]) => {
      if (current?.relPath === entry.relPath) toggle();
      else
        playQueue(
          queue,
          queue.findIndex((e) => e.relPath === entry.relPath),
        );
    },
    [current, toggle, playQueue],
  );

  const goToFile = useCallback(
    (entry: ObsEntry) => {
      const folder = folderHref(
        entry.relPath.slice(0, Math.max(0, entry.relPath.lastIndexOf("/"))),
        entry.kind === "audio",
      );
      navigate(
        `${folder}${folder.includes("?") ? "&" : "?"}focus=${encodeURIComponent(entry.relPath)}`,
      );
      onClose();
    },
    [navigate, onClose],
  );

  return (
    <SearchModal
      query={query}
      onQueryChange={setQuery}
      pending={pending}
      error={search.isError ? search.error : null}
      onRetry={() => void search.refetch()}
      result={typed !== "" && !pending ? (search.data ?? null) : null}
      playingPath={current?.relPath ?? null}
      playing={playing}
      onPlayAudio={playAudio}
      onGoToFile={goToFile}
      onClose={onClose}
    />
  );
}
