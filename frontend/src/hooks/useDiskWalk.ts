import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { joinPath } from "@/lib/folderTree";

const SHOW_EVERY_MS = 200;

interface Walk {
  top: string;
  paths: string[];
  state: "running" | "done" | "broken";
}

/** Every folder below `top`, read once from the server's disk when `start` is first called. */
export function useDiskWalk(top: string, scannedOnly: boolean) {
  const [walk, setWalk] = useState<Walk | null>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const current = walk?.top === top ? walk : null;

  const start = () => {
    if (current && current.state !== "broken") return;
    running.current?.abort();
    const stop = new AbortController();
    running.current = stop;
    const paths: string[] = [];
    let shownAt = 0;
    const show = (state: Walk["state"]) => {
      if (stop.signal.aborted) return;
      setWalk({ top, paths: [...paths], state });
    };
    show("running");
    api
      .fsFolders(
        top,
        scannedOnly,
        (batch) => {
          for (const path of batch) paths.push(joinPath(top, path));
          if (Date.now() - shownAt < SHOW_EVERY_MS) return;
          shownAt = Date.now();
          show("running");
        },
        stop.signal,
      )
      .then(
        () => show("done"),
        () => show("broken"),
      );
  };

  return {
    paths: current?.paths,
    looking: current?.state === "running",
    broken: current?.state === "broken",
    start,
  };
}
