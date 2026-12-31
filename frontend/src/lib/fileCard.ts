export type CardShape = "4:3" | "16:9";

/** What a page's cards show, each kind with a shape of its own. `mixed` is Organize. */
export type CardKind = "video" | "image" | "mixed";

export const CARD_SHAPES: readonly CardShape[] = ["4:3", "16:9"];
export const DEFAULT_SHAPE: Record<CardKind, CardShape> = {
  video: "16:9",
  image: "4:3",
  mixed: "4:3",
};
export const SHAPE_CLASS: Record<CardShape, string> = {
  "4:3": "aspect-4/3",
  "16:9": "aspect-video",
};
const RATIO: Record<CardShape, number> = { "4:3": 4 / 3, "16:9": 16 / 9 };

/** The text under a card's picture (a name and one line about it) and the space below it. */
const TEXT = 56;

/**
 * What a `VirtualizedGrid` of `FileGridCard`s needs to lay them out. `extra` is the height of what
 * a page adds to the text.
 */
export function fileCardGrid(size: number, shape: CardShape, extra = 0) {
  const chrome = TEXT + extra;
  return {
    mode: "grid",
    minColumnWidth: size,
    itemAspectRatio: RATIO[shape],
    itemChromeHeight: chrome,
    itemHeight: chrome + size / RATIO[shape],
    gap: 16,
  } as const;
}
