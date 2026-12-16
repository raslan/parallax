/** A job's folder scope: `folder` is relative to the library root; leave it out for the whole library. */
export interface ScopeOptions {
  folder?: string;
  recurse?: boolean;
}

/** The query string (with its `?`, or empty) for a scoped request. */
export function scopeQuery(opts: ScopeOptions = {}): string {
  const q = new URLSearchParams();
  if (opts.folder !== undefined) q.set("folder", opts.folder);
  if (opts.recurse !== undefined) q.set("recurse", String(opts.recurse));
  const text = q.toString();
  return text ? `?${text}` : "";
}
