import { MarkOrbit } from "./MarkOrbit";

/** The P lettermark with its own star in orbit; a decorative brand mark, so hidden from assistive tech. */
export function ParallaxMark({
  size,
  animate = false,
  className,
}: {
  size: number;
  animate?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="-50 -50 100 100"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
    >
      <text
        x="0"
        y="22"
        textAnchor="middle"
        fontFamily="monospace"
        fontSize="62"
        fontWeight="700"
        fill="var(--px-accent)"
      >
        P
      </text>
      <MarkOrbit tilt={25} small={size < 28} animate={animate} />
    </svg>
  );
}
