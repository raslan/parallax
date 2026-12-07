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

/** The gap between folder cards, in px. */
export const FOLDER_GAP = 16;

/** How many folder cards a grid `width` px wide holds in a row at a tile size. */
export function folderColumnCount(size: GridSize, width: number): number {
  const { cardWidth, twoAcross } = GRID_SIZES[size];
  const narrowest = Math.min(cardWidth, twoAcross ? (width - FOLDER_GAP) / 2 : width);
  if (narrowest <= 0) return 1;
  // The nudge keeps "exactly two across" from rounding down to one.
  return Math.max(1, Math.floor((width + FOLDER_GAP) / (narrowest + FOLDER_GAP) + 1e-6));
}

export const GRID_STORAGE_KEY = "parallax-observatory-grid";

export function isGridSize(v: unknown): v is GridSize {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(GRID_SIZES, v);
}
