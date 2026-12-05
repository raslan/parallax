import type { CSSProperties } from "react";

/**
 * The Subtitles matches table: the episode, then a column per wanted language. Where the table
 * (the `matches` container) is too narrow to read as columns, a row stacks and each cell names
 * its language.
 */
export const MATCH_GRID = "grid grid-cols-1 @2xl/matches:grid-cols-(--match-cols)";

export const matchColumns = (languages: number) =>
  ({ "--match-cols": `5.5rem repeat(${languages}, minmax(0, 1fr))` }) as CSSProperties;
