/** Where a folder opens in Observatory: audio lives on its own page. */
export function folderHref(path: string, audio = false): string {
  const base = audio ? "/observatory/audio" : "/observatory";
  return path ? `${base}?path=${encodeURIComponent(path)}` : base;
}
