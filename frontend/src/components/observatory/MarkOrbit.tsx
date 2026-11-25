import { useMediaQuery } from "@/hooks/useMediaQuery";

const ORBIT_PATH = "M-40 0 A40 15 0 1 1 40 0 A40 15 0 1 1 -40 0";

/**
 * The tilted orbit ring and its crosshair star, shared by both brand marks.
 * The star only moves when `animate` is set and the viewer has not asked for reduced motion.
 */
export function MarkOrbit({
  tilt,
  small,
  animate,
}: {
  tilt: number;
  small: boolean;
  animate: boolean;
}) {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const moving = animate && !reduced;
  const arm = small ? 9 : 5.5;
  return (
    <g transform={`rotate(${tilt})`}>
      <ellipse
        rx="40"
        ry="15"
        fill="none"
        stroke="var(--px-accent)"
        strokeWidth={small ? 2.4 : 0.8}
        opacity={small ? 0.4 : 0.35}
      />
      <g>
        {moving && <animateMotion dur="7s" repeatCount="indefinite" path={ORBIT_PATH} />}
        <circle cx={moving ? 0 : 40} r={small ? 6 : 2.6} fill="var(--px-accent)" />
        <line
          x1={moving ? 0 : 40}
          y1={-arm}
          x2={moving ? 0 : 40}
          y2={arm}
          stroke="var(--px-accent)"
          strokeWidth={small ? 1.6 : 1}
          opacity="0.6"
        />
        <line
          x1={(moving ? 0 : 40) - arm}
          y1="0"
          x2={(moving ? 0 : 40) + arm}
          y2="0"
          stroke="var(--px-accent)"
          strokeWidth={small ? 1.6 : 1}
          opacity="0.6"
        />
      </g>
    </g>
  );
}
