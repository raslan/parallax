import { useCallback, useState } from "react";
import { GRID_STORAGE_KEY, isGridSize, type GridSize } from "@/lib/observatoryGrid";

function read(): GridSize {
  try {
    const v = localStorage.getItem(GRID_STORAGE_KEY);
    return isGridSize(v) ? v : "s";
  } catch {
    return "s";
  }
}

/** The tile size of this device's Library, remembered in the browser (not in the URL). */
export function useGridSize(): [GridSize, (next: GridSize) => void] {
  const [size, setSize] = useState<GridSize>(read);
  const update = useCallback((next: GridSize) => {
    setSize(next);
    try {
      localStorage.setItem(GRID_STORAGE_KEY, next);
    } catch {
      // storage unavailable: the choice lasts until the page closes
    }
  }, []);
  return [size, update];
}
