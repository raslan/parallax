export type ObsKind = "video" | "image" | "audio";

export type ObsSort = "name" | "date" | "size";

/** The Library page's All / Photos / Videos switch. */
export type LibraryKind = "all" | "image" | "video";
export type LibraryBrowse = "browse" | "favorites";
/** Favorites grouped under their folders, or one flat list. */
export type FavoritesLayout = "folders" | "all";

export type ObsEntry = {
  /** Path from the Observatory root, `/`-separated. Unique and the entry's identity. */
  relPath: string;
  name: string;
  kind: ObsKind;
  size: number;
  /** Seconds since the epoch. */
  mtime: number;
  /** Stored frame size, before any EXIF rotation. Null for audio. */
  width: number | null;
  height: number | null;
  /** Seconds. Null for images. */
  duration: number | null;
  /** EXIF orientation 1-8 (5-8 display with width and height swapped); null when unknown. */
  orientation: number | null;
  /** When the media was captured (seconds since the epoch), null when unknown. */
  takenAt: number | null;
  /** The file is gone from disk. A missing entry keeps its favorite flag. */
  missing: boolean;
  favorite: boolean;
};

export type ObsFolder = {
  relPath: string;
  name: string;
  alias: string | null;
  /** relPath of the entry shown as the folder's cover, null for the automatic one. */
  cover: string | null;
  color: string | null;
  /** Direct children only. */
  counts: { video: number; image: number; audio: number; folders: number };
};

export type ObsBreadcrumb = { relPath: string; name: string };

export type ObsFolderView = {
  folder: ObsFolder;
  breadcrumbs: ObsBreadcrumb[];
  subfolders: ObsFolder[];
  entries: ObsEntry[];
};

export type ObsSearchResult = {
  folders: ObsFolder[];
  video: ObsEntry[];
  image: ObsEntry[];
  audio: ObsEntry[];
};

/**
 * One media folder Observatory browses (`GET /api/observatory/roots`). The app shows the first
 * one today; every API call takes an optional `rootId` that defaults to it.
 */
export type ObsRoot = {
  id: number;
  path: string;
  name: string;
  position: number;
  lastScanAt: string | null;
  lastScanStatus: "ok" | "unavailable" | "root_changed" | null;
  scanActive: boolean;
};

export type ObsScanState = { status: "done"; scanned: number };

export type ObsFolderOptions = { kind?: ObsKind; sort?: ObsSort };
