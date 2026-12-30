import type { ReactNode } from "react";

/**
 * A drawer's settings in two halves: one above the other, and side by side once the drawer is
 * wide. Two columns of their own, so opening a setting never moves one to the other side.
 */
export function SettingsColumns({ children }: { children: [ReactNode, ReactNode] }) {
  return (
    <div className="grid items-start gap-2 @lg/drawer:grid-cols-2">
      <div className="grid min-w-0 gap-2">{children[0]}</div>
      <div className="grid min-w-0 gap-2">{children[1]}</div>
    </div>
  );
}
