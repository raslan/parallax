import { useLongPress } from "@/hooks/useLongPress";

/**
 * What a click on a file does. `selecting` is the page's select mode: on, a click selects; off, it
 * opens the file, and holding a finger on it selects it. Left out, a click selects, or opens where
 * `clickAction` says so.
 */
export function useFileClick({
  selecting,
  selectable,
  playable,
  clickAction = "select",
  onToggle,
  onPlay,
}: {
  selecting: boolean | undefined;
  selectable: boolean;
  playable: boolean;
  clickAction?: "select" | "play";
  onToggle: () => void;
  onPlay: () => void;
}) {
  const opens = playable && (clickAction === "play" || selecting === false);
  const hold = useLongPress(selecting !== undefined && selectable ? onToggle : undefined);
  return { onClick: opens ? onPlay : selectable ? onToggle : undefined, hold };
}
