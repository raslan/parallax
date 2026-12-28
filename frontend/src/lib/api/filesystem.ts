import { rawReq, req } from "./client";

const query = (path: string, scannedOnly: boolean) =>
  `path=${encodeURIComponent(path)}${scannedOnly ? "&scanned_only=true" : ""}`;

export const filesystemApi = {
  fsBrowse: (path: string, scannedOnly = false) =>
    req<{ path: string; parent: string | null; dirs: string[] }>(
      `/fs/browse?${query(path, scannedOnly)}`,
    ),
  /**
   * Every folder below `path`, relative to it, handed over as the server finds them. Rejects
   * when the list breaks off before its end.
   */
  fsFolders: async (
    path: string,
    scannedOnly: boolean,
    onBatch: (paths: string[]) => void,
    signal: AbortSignal,
  ): Promise<void> => {
    const res = await rawReq(`/fs/folders?${query(path, scannedOnly)}`, { signal });
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    let done = false;
    for (;;) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      const lines = (rest + decoder.decode(chunk.value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const value = JSON.parse(line) as string[] | { done: true };
        if (Array.isArray(value)) onBatch(value);
        else done = true;
      }
    }
    if (!done) throw new Error("The folder list broke off");
  },
};
