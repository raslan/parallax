import type { ReactNode } from "react";

/**
 * A brand mark at icon size: the letter and its star drawn on lucide's 24-unit grid at a lucide
 * weight, so it holds its own beside those icons. The full marks do not: their orbit and font
 * letter blur at 16px. Decorative, so hidden from assistive tech.
 */
export function TabMark({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--px-accent)"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
      <circle cx="19.5" cy="4.5" r="1.75" fill="var(--px-accent)" stroke="none" />
      <path d="M19.5 1v7M16 4.5h7" strokeWidth="1" opacity="0.6" />
    </svg>
  );
}
