import { MarkOrbit } from "./MarkOrbit";
import { TabMark } from "./TabMark";

/** The mark for the phone's bottom bar. */
export function ParallaxTabIcon({ className }: { className?: string }) {
  return (
    <TabMark className={className}>
      <path d="M5 21V4h5.5a5 5 0 0 1 0 10H5" />
    </TabMark>
  );
}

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
