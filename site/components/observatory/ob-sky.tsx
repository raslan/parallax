import { makeStars } from "@/lib/sky";

const DEPTHS = [
  { fall: 180, count: 70, seed: 11, sizes: [1, 1.6], opacity: [0.25, 0.55] },
  { fall: 110, count: 34, seed: 23, sizes: [1.4, 2.2], opacity: [0.35, 0.7] },
  { fall: 70, count: 14, seed: 37, sizes: [2, 3], opacity: [0.45, 0.85] },
] as const;

/** Decorative falling stars in three depths. Two identical tiles let the fall loop without a seam. */
export function ObSky({ seed = 0 }: { seed?: number }) {
  return (
    <div className="ob-sky" aria-hidden="true">
      {DEPTHS.map((d, li) => {
        const stars = makeStars(
          d.count,
          d.seed + seed * 7,
          [...d.sizes] as [number, number],
          [...d.opacity] as [number, number],
        );
        return (
          <div key={li} className="ob-layer" style={{ animationDuration: `${d.fall}s` }}>
            {[0, 1].map((tile) => (
              <div key={tile} className="ob-tile">
                {stars.map((s, i) => (
                  <span
                    key={i}
                    className={s.twinkle ? "ob-star ob-twinkle" : "ob-star"}
                    style={{
                      left: `${s.x}%`,
                      top: `${s.y}%`,
                      width: s.size,
                      height: s.size,
                      opacity: s.opacity,
                      animationDelay: `${s.delay}s`,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
