export interface JustifiedInput {
  id: string;
  /** Width / height, already swapped for EXIF rotation upstream. */
  aspect: number;
}

export interface JustifiedRow {
  height: number;
  items: { id: string; width: number }[];
}

interface LayoutOptions {
  targetHeight: number;
  gap: number;
  /** Floor for a row's height (the mobile floor); wins over fitting the width. */
  minHeight?: number;
}

/** Aspect ratios outside this range would make a sliver or a banner. */
export const MIN_ASPECT = 0.5;
export const MAX_ASPECT = 3;

const clampAspect = (aspect: number) =>
  Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, Number.isFinite(aspect) ? aspect : 1));

/**
 * Justified rows: items keep their aspect at roughly `targetHeight`; each row except
 * the last is scaled so its widths plus gaps equal `width` exactly (cumulative rounding
 * leaves no sub-pixel overflow). The last row keeps the target height and is never
 * stretched. Linear in the number of items.
 */
export function layoutRows(
  items: readonly JustifiedInput[],
  width: number,
  { targetHeight, gap, minHeight = 0 }: LayoutOptions,
): JustifiedRow[] {
  const total = Math.floor(width);
  if (items.length === 0 || total <= 0) return [];

  const rows: JustifiedRow[] = [];
  let start = 0;
  let natural = 0; // sum of item widths at the target height

  const closeRow = (end: number) => {
    const slice = items.slice(start, end);
    const gaps = gap * (slice.length - 1);
    const widths = slice.map((it) => clampAspect(it.aspect) * targetHeight);
    const avail = total - gaps;
    const scale = avail / natural;
    const out: { id: string; width: number }[] = [];
    let cum = 0;
    let prev = 0;
    slice.forEach((it, i) => {
      cum += widths[i]! * scale;
      const edge = i === slice.length - 1 ? avail : Math.round(cum);
      out.push({ id: it.id, width: edge - prev });
      prev = edge;
    });
    rows.push({ height: Math.max(Math.round(targetHeight * scale), minHeight), items: out });
  };

  for (let i = 0; i < items.length; i++) {
    natural += clampAspect(items[i]!.aspect) * targetHeight;
    const count = i - start + 1;
    if (natural + gap * (count - 1) >= total) {
      closeRow(i + 1);
      start = i + 1;
      natural = 0;
    }
  }
  if (start < items.length) {
    const slice = items.slice(start);
    // Cumulative rounding, clamped so rounding up can never push the row past the width.
    const avail = total - gap * (slice.length - 1);
    let cum = 0;
    let prev = 0;
    const out = slice.map((it) => {
      cum += clampAspect(it.aspect) * targetHeight;
      const edge = Math.min(avail, Math.round(cum));
      const width = edge - prev;
      prev = edge;
      return { id: it.id, width };
    });
    rows.push({ height: targetHeight, items: out });
  }
  return rows;
}
