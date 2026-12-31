import { useEffect, useEffectEvent, useRef, useState } from "react";

/**
 * Request/response plumbing for a module Web Worker, shared by every hook that
 * offloads a pure computation (`useClusterDuplicates`, `useNameGroups`, Audio
 * Duplicates' clustering). `createWorker` runs once on mount (keep the literal
 * `new Worker(new URL("…", import.meta.url), { type: "module" })` in the caller so
 * Vite can bundle it) and the worker is terminated on unmount. Each new `request`
 * identity (memoise it) is posted with an incrementing `requestId`; answers whose
 * id isn't the latest are dropped, so a slow stale run can't clobber a newer one.
 * The previous `response` stays while a new request is `pending`; `answered` is the request it is
 * the answer to.
 */
export function useWorkerRequest<
  Req extends { requestId: number },
  Res extends { requestId: number },
  Asked extends Omit<Req, "requestId"> = Omit<Req, "requestId">,
>(
  createWorker: () => Worker,
  request: Asked,
  { initialPending = true }: { initialPending?: boolean } = {},
) {
  const [answer, setAnswer] = useState<{ response: Res; answered: Asked } | null>(null);
  const [pending, setPending] = useState(initialPending);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const askedRef = useRef(request);

  // The worker is created once per mount; a new `createWorker` identity is ignored.
  const spawn = useEffectEvent(() => createWorker());
  useEffect(() => {
    const worker = spawn();
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<Res>) => {
      if (event.data.requestId !== requestIdRef.current) return; // stale, a newer request is in flight
      setAnswer({ response: event.data, answered: askedRef.current });
      setPending(false);
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;
    const requestId = ++requestIdRef.current;
    askedRef.current = request;
    setPending(true);
    worker.postMessage({ ...request, requestId });
  }, [request]);

  return {
    response: answer?.response ?? null,
    answered: answer?.answered ?? null,
    pending,
  };
}
