import { describe, it, expect } from "vitest";
import { layoutRows, MIN_ASPECT, MAX_ASPECT } from "./justifiedRows";

const make = (n: number, aspect = 1.5) =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i}`, aspect }));

const opts = { targetHeight: 200, gap: 8 };

describe("layoutRows", () => {
  it("returns no rows for no items", () => {
    expect(layoutRows([], 1000, opts)).toEqual([]);
  });

  it("returns no rows when the width is not measured yet", () => {
    expect(layoutRows(make(5), 0, opts)).toEqual([]);
  });

  it("fills every non-last row to exactly the width, gaps included", () => {
    for (const width of [640, 777, 1013, 1280]) {
      const rows = layoutRows(make(40, 1.37), width, opts);
      expect(rows.length).toBeGreaterThan(1);
      for (const row of rows.slice(0, -1)) {
        const sum = row.items.reduce((s, it) => s + it.width, 0);
        expect(sum + opts.gap * (row.items.length - 1)).toBe(width);
        expect(Number.isInteger(row.height)).toBe(true);
        expect(row.height).toBeGreaterThan(0);
        expect(row.height).toBeLessThanOrEqual(opts.targetHeight);
      }
    }
  });

  it("keeps the target height on the last row and never stretches it", () => {
    const rows = layoutRows(make(7, 1), 1000, opts);
    const last = rows[rows.length - 1]!;
    expect(last.height).toBe(opts.targetHeight);
    const sum = last.items.reduce((s, it) => s + it.width, 0) + opts.gap * (last.items.length - 1);
    expect(sum).toBeLessThan(1000);
  });

  it("keeps every item in exactly one row, in order", () => {
    const items = make(25, 0.8);
    const ids = layoutRows(items, 900, opts).flatMap((r) => r.items.map((it) => it.id));
    expect(ids).toEqual(items.map((i) => i.id));
  });

  it("clamps extreme aspect ratios to sane widths", () => {
    const [tall] = layoutRows([{ id: "t", aspect: 0.1 }], 2000, opts);
    const [wide] = layoutRows([{ id: "w", aspect: 10 }], 4000, opts);
    expect(tall!.items[0]!.width).toBe(Math.round(MIN_ASPECT * opts.targetHeight));
    expect(wide!.items[0]!.width).toBe(Math.round(MAX_ASPECT * opts.targetHeight));
  });

  it("never lets one item exceed the container", () => {
    const [row] = layoutRows([{ id: "w", aspect: 10 }], 300, opts);
    expect(row!.items[0]!.width).toBeLessThanOrEqual(300);
  });

  it("lets the minHeight floor win on narrow widths", () => {
    // Unfloored, rows here are under 150px tall (a lone 1.5-aspect item at 180px is 120px),
    // so a 150px floor must be what sets the height.
    const unfloored = layoutRows(make(6, 1.5), 180, opts);
    expect(unfloored[0]!.height).toBeLessThan(150);
    const rows = layoutRows(make(6, 1.5), 180, { ...opts, minHeight: 150 });
    for (const row of rows) expect(row.height).toBe(150);
    for (const row of rows.slice(0, -1)) {
      const sum = row.items.reduce((s, it) => s + it.width, 0) + opts.gap * (row.items.length - 1);
      expect(sum).toBe(180);
    }
  });

  it("never lets any row, last included, exceed the width with many fractional items", () => {
    const items = Array.from({ length: 300 }, (_, i) => ({
      id: `f${i}`,
      aspect: 0.5 + (i % 7) * 0.113,
    }));
    for (const width of [301, 517, 999, 1311]) {
      for (const row of layoutRows(items, width, { targetHeight: 37, gap: 3 })) {
        const sum = row.items.reduce((s, it) => s + it.width, 0) + 3 * (row.items.length - 1);
        expect(sum).toBeLessThanOrEqual(width);
        for (const it of row.items) expect(it.width).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("lays out 7,000 items in under 100 ms", () => {
    const items = Array.from({ length: 7000 }, (_, i) => ({
      id: `i${i}`,
      aspect: 0.5 + (i % 9) / 4,
    }));
    const t = performance.now();
    const rows = layoutRows(items, 1400, opts);
    expect(performance.now() - t).toBeLessThan(100);
    expect(rows.reduce((s, r) => s + r.items.length, 0)).toBe(7000);
  });
});
