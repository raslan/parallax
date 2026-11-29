/** How big the Library's photo and video tiles are. The page width and padding do not change with it. */
export type GridSize = "s" | "m" | "l" | "xl";

export const GRID_SIZES: Record<
  GridSize,
  {
    label: string;
    rowHeight: number;
    minHeight: number;
    /** The narrowest a folder card gets, in px. */
    cardWidth: number;
  }
> = {
  s: { label: "S", rowHeight: 180, minHeight: 110, cardWidth: 260 },
  m: { label: "M", rowHeight: 260, minHeight: 150, cardWidth: 340 },
  l: { label: "L", rowHeight: 360, minHeight: 200, cardWidth: 440 },
  xl: { label: "XL", rowHeight: 520, minHeight: 280, cardWidth: 600 },
};

export const GRID_STORAGE_KEY = "parallax-observatory-grid";

export function isGridSize(v: unknown): v is GridSize {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(GRID_SIZES, v);
}
