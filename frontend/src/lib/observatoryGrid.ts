/** How big the Library's photo and video tiles are. The page width and padding do not change with it. */
export type GridSize = "s" | "m" | "l" | "xl";

export const GRID_SIZES: Record<GridSize, { label: string; rowHeight: number; minHeight: number }> =
  {
    s: { label: "S", rowHeight: 180, minHeight: 110 },
    m: { label: "M", rowHeight: 260, minHeight: 150 },
    l: { label: "L", rowHeight: 360, minHeight: 200 },
    xl: { label: "XL", rowHeight: 520, minHeight: 280 },
  };

/** The gap between folder cards, in px. */
export const FOLDER_GAP = 16;

/** Counts like a justified row of 4:3 photos: take the card that crosses the width, then shrink. */
export function folderColumnCount(size: GridSize, width: number): number {
  const card = (GRID_SIZES[size].rowHeight * 4) / 3;
  return Math.max(1, Math.ceil((width + FOLDER_GAP) / (card + FOLDER_GAP)));
}

export const GRID_STORAGE_KEY = "parallax-observatory-grid";

export function isGridSize(v: unknown): v is GridSize {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(GRID_SIZES, v);
}
