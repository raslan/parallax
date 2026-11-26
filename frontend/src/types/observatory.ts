export type ObsKind = "video" | "image" | "audio";

export type ObsSort = "name" | "extension" | "size" | "duration" | "bitrate" | "date" | "added";
export type ObsSortDir = "asc" | "desc";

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
  /** The size as displayed (the scanner swaps it for EXIF orientations 5-8). Null for audio. */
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
  /** A Live Photo's clip (an entry path the Library hides). Null or absent: none, or not looked for yet. */
  liveClip?: string | null;
  /** False for a photo whose clip has not been looked for yet (`liveClips` answers it); absent counts as checked. */
  liveChecked?: boolean;
};

/** `POST /live-clips`: each asked path to its Live Photo clip's path, or null. */
export type ObsLiveClips = { clips: Record<string, string | null> };

export type ObsFolder = {
  relPath: string;
  name: string;
  alias: string | null;
  /** relPath of the cover: the one the user picked, else the folder's first photo or video. */
  cover: string | null;
  /** True only when `cover` is the user's own pick (not the automatic one). */
  coverPicked: boolean;
  /** The newest photo or video anywhere inside the folder (by capture time, else mtime): the
   * thumbnail its card shows. Never a missing file or a paired Live Photo clip. */
  latest: string | null;
  /** The cover's dominant colour as `#rrggbb`, null when unknown or unreadable. */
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
  lastScanStatus: ObsScanStatus | null;
  scanActive: boolean;
};

type ObsScanStatus = "ok" | "unavailable" | "root_changed";

/** `GET /api/observatory/root`: the first folder and how its last scan went. */
export type ObsRootState = {
  root: string | null;
  lastScanAt: string | null;
  lastScanStatus: ObsScanStatus | null;
  scanActive: boolean;
};

/** `PUT /root`: the state after the change, plus the scan it started (null when none). */
export type ObsRootChanged = ObsRootState & { jobId: number | null };

/** `POST /scan`: the queued scan job. */
export type ObsScanStarted = { jobId: number };

/** What `PUT /favorites` answers. */
export type ObsFavoriteResult = { relPath: string; favorite: boolean };

export type ObsThumbSize = 240 | 480 | 960;

export type ObsFolderOptions = { kind?: ObsKind; sort?: ObsSort; dir?: ObsSortDir };
