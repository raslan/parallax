import type { ReactNode } from "react";
import { CurrentRootContext, useCurrentRootState } from "@/hooks/observatory/useCurrentRoot";

export function CurrentRootProvider({ children }: { children: ReactNode }) {
  const value = useCurrentRootState();
  return <CurrentRootContext.Provider value={value}>{children}</CurrentRootContext.Provider>;
}
