/** The text under a card's picture (a name and one line about it) and the space below it. */
const TEXT = 56;

/**
 * What a `VirtualizedGrid` of `FileGridCard`s needs to lay them out. `extra` is the height of what
 * a page adds to the text.
 */
export function fileCardGrid(size: number, extra = 0) {
  const chrome = TEXT + extra;
  return {
    mode: "grid",
    minColumnWidth: size,
    itemAspectRatio: 4 / 3,
    itemChromeHeight: chrome,
    itemHeight: chrome + size * 0.75,
    gap: 16,
  } as const;
}
