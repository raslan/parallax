import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";

/**
 * What an Observatory hook or component needs around it in a test: a query client and a router
 * at `url` (carry `?root=<id>` to choose the library) with the current-library provider inside.
 */
export function observatoryWrapper(url = "/observatory?root=1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <CurrentRootProvider>{children}</CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { client, wrapper };
}
