import type { CSSProperties } from "react";

/**
 * The Subtitles matches table: the episode, then a column per wanted language. Below `sm` the
 * columns would be too narrow to read, so a row stacks and each cell names its language.
 */
export const MATCH_GRID = "grid grid-cols-1 sm:grid-cols-(--match-cols)";

export const matchColumns = (languages: number) =>
  ({ "--match-cols": `5.5rem repeat(${languages}, minmax(0, 1fr))` }) as CSSProperties;
