import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * The column count of what CSS would write as `grid-cols-A sm:grid-cols-B md:grid-cols-C
 * lg:grid-cols-D`, for a virtualised grid, which has to know it to cut its rows. `md` is the
 * desktop layout, as in `index.css`.
 */
export function useBreakpointColumns(base: number, sm: number, md: number, lg: number): number {
  const isSm = useMediaQuery("(min-width: 40rem)");
  const isMd = useIsDesktop();
  const isLg = useMediaQuery("(min-width: 64rem)");
  return isLg ? lg : isMd ? md : isSm ? sm : base;
}
