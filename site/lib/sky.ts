export type Star = {
  x: number;
  y: number;
  size: number;
  opacity: number;
  twinkle: boolean;
  delay: number;
};

/** Small seeded generator, so the server and the browser draw the same sky. */
export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function makeStars(
  count: number,
  seed: number,
  sizes: [number, number],
  opacity: [number, number],
): Star[] {
  const r = rng(seed);
  return Array.from({ length: count }, () => ({
    x: r() * 100,
    y: r() * 100,
    size: sizes[0] + r() * (sizes[1] - sizes[0]),
    opacity: opacity[0] + r() * (opacity[1] - opacity[0]),
    twinkle: r() < 0.18,
    delay: r() * 6,
  }));
}
