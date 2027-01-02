const KEY = "parallax-reloaded-for";

export function reloadPage(): void {
  window.location.reload();
}

/** The main script the server hands out now, named after its contents; null when it cannot say. */
async function servedVersion(): Promise<string | null> {
  try {
    const res = await fetch("/", { cache: "no-store" });
    if (!res.ok) return null;
    const html = new DOMParser().parseFromString(await res.text(), "text/html");
    return html.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;
  } catch {
    return null;
  }
}

/** An update removes the old version's files. Reloads at most once for each version served. */
export async function reloadForMissingCode(reload = reloadPage): Promise<void> {
  const version = await servedVersion();
  if (!version) return;
  try {
    if (sessionStorage.getItem(KEY) === version) return;
    sessionStorage.setItem(KEY, version);
  } catch {
    // Unable to remember the attempt, a reload could repeat forever.
    return;
  }
  reload();
}
