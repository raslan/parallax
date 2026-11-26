import { createContext, useContext, type ReactNode } from "react";

export type ConfirmOptions = {
  title?: string;
  description: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** Style the confirm button as destructive (red). */
  destructive?: boolean;
  /**
   * A second step for irreversible actions: renders a checkbox with this label
   * ("I'm sure") that must be ticked before the confirm button enables. It starts
   * unticked on every open.
   */
  acknowledge?: string;
};

export type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

export const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Promise-based replacement for window.confirm(), rendered via the shadcn AlertDialog. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within <ConfirmProvider>");
  return ctx;
}
