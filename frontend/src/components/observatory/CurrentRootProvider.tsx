import type { ReactNode } from "react";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { CurrentRootContext, useCurrentRootState } from "@/hooks/observatory/useCurrentRoot";

export function CurrentRootProvider({ children }: { children: ReactNode }) {
  const value = useCurrentRootState();
  // Files that change on disk refresh the rows every view is built from.
  useLiveCatalogue("video", null);
  useLiveCatalogue("image", null);
  useLiveCatalogue("audio", null);
  return <CurrentRootContext.Provider value={value}>{children}</CurrentRootContext.Provider>;
}
