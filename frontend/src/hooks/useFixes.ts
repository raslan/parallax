import { useState } from "react";

/** A page's fixes: which are in use, and each one's values, kept while it is removed. */
export function useFixes<K extends string, V>(order: readonly K[], defaults: V) {
  const [active, setActive] = useState<ReadonlySet<K>>(() => new Set());
  const [values, setValues] = useState(defaults);
  return {
    values,
    has: (key: K) => active.has(key),
    /** In the page's order, not the order added. */
    inUse: order.filter((k) => active.has(k)),
    add: (key: K) => setActive((s) => new Set(s).add(key)),
    remove: (key: K) => setActive((s) => new Set([...s].filter((k) => k !== key))),
    change: (patch: Partial<V>) => setValues((v) => ({ ...v, ...patch })),
  };
}
