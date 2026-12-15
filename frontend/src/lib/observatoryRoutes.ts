/** Where Observatory's libraries are managed: the folders added in Parallax's Settings. */
export const LIBRARIES_SETTINGS_PATH = "/settings?tab=libraries";

export type ObservatorySection = "library" | "folders" | "audio";

const BASE: Record<ObservatorySection, string> = {
  library: "/observatory",
  folders: "/observatory/folders",
  audio: "/observatory/audio",
};

function search(params: [string, string | null][]): string {
  const set = params.filter((p): p is [string, string] => p[1] !== null);
  return set.length === 0
    ? ""
    : `?${set.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** An Observatory page in one library. */
export function observatoryHref(rootId: number | null, section: ObservatorySection): string {
  return BASE[section] + search([["root", rootId === null ? null : String(rootId)]]);
}

/** Where a folder opens in Observatory: audio lives on its own page. Always names the library. */
export function folderHref(path: string, rootId: number | null, audio = false): string {
  return (
    BASE[audio ? "audio" : "folders"] +
    search([
      ["root", rootId === null ? null : String(rootId)],
      // The Audio page opens in the library's audio start when `path` is absent, so its top is asked for.
      ["path", path === "" && !audio ? null : path],
    ])
  );
}
