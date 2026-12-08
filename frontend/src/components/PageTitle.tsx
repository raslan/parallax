import type { ReactNode } from "react";
import { DocsLink } from "./DocsLink";

export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>
      <DocsLink />
    </div>
  );
}
