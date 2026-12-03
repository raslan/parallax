/** How big the Library's photo and video tiles are. The page width and padding do not change with it. */
export type GridSize = "s" | "m" | "l" | "xl";

export const GRID_SIZES: Record<
  GridSize,
  {
    label: string;
    rowHeight: number;
    minHeight: number;
    /** The narrowest a folder card gets, in px, where the row is wide enough. */
    cardWidth: number;
    /** Whether a narrow screen still holds two folder cards in a row, shrinking them to fit. */
    twoAcross?: boolean;
  }
> = {
  s: { label: "S", rowHeight: 180, minHeight: 110, cardWidth: 260, twoAcross: true },
  m: { label: "M", rowHeight: 260, minHeight: 150, cardWidth: 340 },
  l: { label: "L", rowHeight: 360, minHeight: 200, cardWidth: 440 },
  xl: { label: "XL", rowHeight: 520, minHeight: 280, cardWidth: 600 },
};

/** `grid-template-columns` of the folder cards at a tile size, for a grid with `gap-4` (1rem). */
export function folderColumns(size: GridSize): string {
  const { cardWidth, twoAcross } = GRID_SIZES[size];
  const widest = twoAcross ? "(100% - 1rem) / 2" : "100%";
  return `repeat(auto-fill, minmax(min(${cardWidth}px, ${widest}), 1fr))`;
}

export const GRID_STORAGE_KEY = "parallax-observatory-grid";

export function isGridSize(v: unknown): v is GridSize {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(GRID_SIZES, v);
}
