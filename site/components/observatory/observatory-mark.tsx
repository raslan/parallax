"use client";

import { useSyncExternalStore } from "react";

const ORBIT_PATH = "M-40 0 A40 15 0 1 1 40 0 A40 15 0 1 1 -40 0";
const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

// The server and the first paint assume reduced motion, so SMIL never starts for people who asked for none.
function useReducedMotion() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => true,
  );
}

/** The Observatory mark: a mono "O" with a tilted ring and a crosshair star that orbits when `animate` is set. */
export function ObservatoryMark({
  className,
  animate = false,
}: {
  className?: string;
  animate?: boolean;
}) {
  const moving = animate && !useReducedMotion();
  const x = moving ? 0 : 40;
  return (
    <svg viewBox="-50 -50 100 100" className={className} aria-hidden="true">
      <text
        x="0"
        y="22"
        textAnchor="middle"
        fontFamily="ui-monospace, Menlo, Consolas, monospace"
        fontSize="62"
        fontWeight="700"
        fill="currentColor"
      >
        O
      </text>
      <g transform="rotate(-25)">
        <ellipse
          rx="40"
          ry="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.8"
          opacity="0.5"
        />
        <g>
          {moving && <animateMotion dur="7s" repeatCount="indefinite" path={ORBIT_PATH} />}
          <circle cx={x} r="2.6" fill="currentColor" />
          <line
            x1={x}
            y1="-5.5"
            x2={x}
            y2="5.5"
            stroke="currentColor"
            strokeWidth="1"
            opacity="0.6"
          />
          <line
            x1={x - 5.5}
            y1="0"
            x2={x + 5.5}
            y2="0"
            stroke="currentColor"
            strokeWidth="1"
            opacity="0.6"
          />
        </g>
      </g>
    </svg>
  );
}
