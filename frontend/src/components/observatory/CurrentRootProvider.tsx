import type { ReactNode } from "react";
import { CurrentRootContext, useCurrentRootState } from "@/hooks/observatory/useCurrentRoot";

/** Owns the current-library state for the Observatory shell; every page and link reads it from here. */
export function CurrentRootProvider({ children }: { children: ReactNode }) {
  const value = useCurrentRootState();
  return <CurrentRootContext.Provider value={value}>{children}</CurrentRootContext.Provider>;
}
