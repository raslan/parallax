import type { ReactNode } from "react";
import { Tip } from "@/components/Tip";

/** A sidebar link, with its name in a tooltip while the sidebar shows icons only. */
export function RailItem({
  label,
  collapsed,
  children,
}: {
  label: string;
  collapsed: boolean;
  children: ReactNode;
}) {
  if (!collapsed) return children;
  // Around the link, not on it: the tooltip would turn NavLink's className function into text.
  return (
    <Tip label={label} side="right">
      <div>{children}</div>
    </Tip>
  );
}
