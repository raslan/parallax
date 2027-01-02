/**
 * Central registry of TanStack Query keys — one namespace per backend resource,
 * matching the `api/*.ts` split. Always build keys through `qk.*` so
 * invalidation (`queryClient.invalidateQueries({ queryKey: qk.files() })`)
 * stays consistent across pages.
 *
 * Convention: `qk.thing()` is the list/root key; `qk.thing(id)` narrows to one
 * record; extra params go in a trailing object so partial keys still match on
 * invalidation.
 */

import type { CatalogueKind } from "@/types/catalogue";
import type { ImageCompressFormat } from "@/types/imageCompress";

export const qk = {
  // ── auth (who is signed in; drives AuthGate) ──
  auth: () => ["auth"] as const,

  stats: () => ["stats"] as const,
  statsSummary: (days: number) => ["stats", "summary", days] as const,
  statsTimeseries: (bucket: string, days: number) => ["stats", "timeseries", bucket, days] as const,
  statsBreakdown: (by: string, days: number) => ["stats", "breakdown", by, days] as const,

  fsBrowse: (path: string, scannedOnly: boolean) => ["fs", "browse", path, scannedOnly] as const,
  /** The nearest folder that exists, for a picker to start at. */
  fsStart: (path: string, scannedOnly: boolean) => ["fs", "start", path, scannedOnly] as const,

  libraryFolders: () => ["library-folders"] as const,
  removedLibraryFolders: () => ["library-folders", "removed"] as const,
  libraryFolderLeftovers: (id: number) => ["library-folders", id, "leftovers"] as const,
  libraryFolderPreview: (path: string) => ["library-folders", "preview", path] as const,
  libraryFolderDirs: (id: number) => ["library-folders", id, "folders"] as const,
  libraryFolderMergePreview: (id: number, source: string, dest: string | null) =>
    ["library-folders", id, "merge-preview", source, dest] as const,
  catalogue: (folderId: number, kind: CatalogueKind) => ["catalogue", folderId, kind] as const,
  catalogueHeavy: (folderId: number, kind: CatalogueKind, fields: string[], scope = "") =>
    ["catalogue", "heavy", folderId, kind, fields.join(","), scope] as const,

  fileDetails: (kind: CatalogueKind, id: number) => ["file-details", kind, id] as const,

  libraries: () => ["libraries"] as const,

  imageLibraries: () => ["image-libraries"] as const,

  audioLibraries: () => ["audio-libraries"] as const,
  // Under "audio-files", which live updates invalidate.
  audioAboveTarget: (libraryId: number, codec: string, kbps: number) =>
    ["audio-files", libraryId, "above-target", codec, kbps] as const,
  audioCompressCodecs: () => ["audio-compress", "codecs"] as const,
  files: (params?: unknown) =>
    params === undefined ? (["files"] as const) : (["files", params] as const),

  images: (params?: unknown) =>
    params === undefined ? (["images"] as const) : (["images", params] as const),
  imageLiveClips: (ids: number[]) =>
    ["images", "live-clips", [...ids].sort((a, b) => a - b)] as const,
  imageCompressEstimate: (
    fileIds: number[],
    format: ImageCompressFormat,
    quality: number,
    maxResolution: number | null,
    strip: boolean,
  ) =>
    [
      "image-compress",
      "estimate",
      [...fileIds].sort((a, b) => a - b),
      format,
      quality,
      maxResolution,
      strip,
    ] as const,
  upscaleTiers: () => ["image-upscale", "tiers"] as const,
  credits: () => ["credits"] as const,

  jobs: () => ["jobs"] as const,
  job: (id: number) => ["jobs", id] as const,
  jobLogs: (id: number) => ["jobs", id, "logs"] as const,

  originals: (kind: string) => ["originals", kind] as const,
  maintenance: (task: string) => ["maintenance", task] as const,

  organizeRoot: () => ["organize", "root"] as const,
  organizeScan: () => ["organize", "scan"] as const,
  /** No path = the prefix of every folder listing (for invalidate/remove). */
  organizeFolder: (path?: string) =>
    path === undefined
      ? (["organize", "folder"] as const)
      : (["organize", "folder", path] as const),
  /** Under the folder listings, so whatever refreshes them refreshes this too. */
  organizeFolders: (root: string) => ["organize", "folder", "all", root] as const,
  organizeFiles: (path?: string) =>
    path === undefined ? (["organize", "files"] as const) : (["organize", "files", path] as const),
  organizeDetails: (path: string) => ["organize", "details", path] as const,
  /** One file's full (uncapped) tags, read when the info panel shows it. */
  organizeTags: (path: string) => ["organize", "tags", path] as const,
  /** Whether and how each of these files' tags can be written (no argument = every plan). */
  organizeTagPlan: (paths?: string[]) =>
    paths === undefined
      ? (["organize", "tag-plan"] as const)
      : (["organize", "tag-plan", paths] as const),

  audioControlsRoot: () => ["audio-controls", "root"] as const,
  audioControlsScan: () => ["audio-controls", "scan"] as const,
  audioControlsFolder: (path?: string) =>
    path === undefined
      ? (["audio-controls", "folder"] as const)
      : (["audio-controls", "folder", path] as const),
  audioControlsFiles: (path?: string) =>
    path === undefined
      ? (["audio-controls", "files"] as const)
      : (["audio-controls", "files", path] as const),
  audioControlsDetails: (path: string) => ["audio-controls", "details", path] as const,
  audioControlsSamples: () => ["audio-controls", "sample"] as const,
  audioControlsSample: (path: string, version: string, track: number) =>
    ["audio-controls", "sample", path, version, track] as const,

  galleryOptions: () => ["galleries", "options"] as const,
  galleryDlInfo: () => ["gallery-dl", "info"] as const,
  galleryYtdlImpersonateTargets: () => ["gallery-dl", "ytdl-impersonate-targets"] as const,
  galleryArchive: () => ["galleries", "archive"] as const,
  galleryUrlLists: () => ["galleries", "urllists"] as const,
  galleryUrlList: (name: string) => ["galleries", "urllists", name] as const,
  galleryListTypes: (name: string) => ["galleries", "urllists", name, "types"] as const,
  galleryListDir: (name: string) => ["galleries", "urllists", name, "dir"] as const,

  shows: () => ["shows"] as const,
  show: (id: number) => ["shows", id] as const,
  showEpisodes: (id: number) => ["shows", id, "episodes"] as const,
  showSourceRemoval: (id: number, sourceId: number) =>
    ["shows", id, "sources", sourceId, "removal"] as const,
  showSourceChange: (id: number, sourceId: number, shorts: boolean | null, live: boolean | null) =>
    ["shows", id, "sources", sourceId, "change", shorts, live] as const,
  showSourceRenumber: (id: number, sourceId: number, to: number) =>
    ["shows", id, "sources", sourceId, "renumber", to] as const,
  showRemoval: (id: number) => ["shows", id, "removal"] as const,
  /** Not under `shows`: reloading the shows must not check the folders on disk again. */
  showFolderChange: (id: number, baseDir: string, move: boolean) =>
    ["show-folder-change", id, baseDir, move] as const,
  showsSettings: () => ["shows", "settings"] as const,
  newShowFolder: (name: string, baseDir: string) => ["shows", "new-folder", name, baseDir] as const,

  settings: () => ["settings"] as const,

  subtitlePacks: () => ["subtitle-packs"] as const,
  speechModels: () => ["speech-models"] as const,
  languageModel: () => ["language-model"] as const,
  hardware: () => ["hardware"] as const,

  models: () => ["models"] as const,
  modelActiveDownload: () => ["models", "active-download"] as const,

  toolUpdates: () => ["tool-updates"] as const,
  ytdlpInfo: () => ["ytdlp", "info"] as const,
  ytdlpImpersonateTargets: () => ["ytdlp", "impersonate-targets"] as const,

  compressCodecs: () => ["compress", "codecs"] as const,
  compressResolutions: () => ["compress", "resolutions"] as const,
  compressAudioOptions: () => ["compress", "audio-options"] as const,
  compressEncoderFamilies: () => ["compress", "encoder-families"] as const,
  // `tracksReadAt`: the answer comes from the same stored tracks, so it goes stale with them.
  compressCombinePreview: (ids: number[], tracksReadAt: number) =>
    ["compress", "combine-preview", ids, tracksReadAt] as const,
  splicePreflight: (
    ids: number[],
    request: {
      referenceId: number | null;
      name: string;
      codec: string;
      outputDir: string | null;
      audioTracks: Record<number, number>;
      subtitles: boolean;
    },
  ) => ["splice", "preflight", ids.join(","), request] as const,

  subtitleScan: (path: string) => ["subtitles", "scan", path] as const,
  subtitleTracks: (path: string) => ["subtitles", "tracks", path] as const,
  translateSources: (path: string) => ["subtitles", "translate-sources", path] as const,
  subtitleGroups: (path: string) => ["subtitles", "groups", path] as const,
  subtitleFiles: (videoPath: string) => ["subtitles", "files", videoPath] as const,
  subtitleRowSearch: (
    video: string,
    language: string,
    providers: string[],
    identity: unknown,
    season: number | null | undefined,
    episode: number | null | undefined,
  ) => ["subtitles", "row-search", video, language, providers, identity, season, episode] as const,
  subtitleRemoveCounts: (videoPaths: string[]) =>
    ["subtitles", "remove-counts", videoPaths] as const,
  subtitleActive: () => ["subtitles", "active"] as const,
  subtitlePreview: (
    video: string,
    provider: string,
    subtitleId: string,
    language: string,
    season?: number | null,
    episode?: number | null,
  ) => ["subtitles", "preview", video, provider, subtitleId, language, season, episode] as const,
  subtitleExistingPreview: (video: string, subtitle: string) =>
    ["subtitles", "existing-preview", video, subtitle] as const,
  /** The temporary preview of a subtitle found beside no video, in one folder. */
  subtitleUnmatchedPreview: (root: string, subtitle: string, video: string) =>
    ["subtitles", "unmatched-preview", root, subtitle, video] as const,
  subtitleReleaseTokens: (release: string, videoName: string) =>
    ["subtitles", "release-tokens", release, videoName] as const,
  subtitleUnmatched: (path: string) => ["subtitles", "unmatched", path] as const,
  subtitleYts: (query: string) => ["subtitles", "yts", query] as const,

  observatory: {
    all: () => ["observatory"] as const,
    // What you chose in one library (favorites, names, covers); every screen's view is built from it
    // and the library's catalogue rows.
    data: (folderId?: number | null) =>
      folderId === undefined
        ? (["observatory", "data"] as const)
        : (["observatory", "data", folderId] as const),
    // Parallax's own lists ask which of their absolute paths are starred.
    favoriteMatch: (paths: string[]) => ["observatory", "favoriteMatch", paths] as const,
    coverColor: (folderId: number, folder: string, path: string) =>
      ["observatory", "coverColor", folderId, folder, path] as const,
    peaks: (relPath: string, rootId?: number | null, size?: number, mtime?: number) =>
      ["observatory", "peaks", relPath, rootId, size, mtime] as const,
    subtitles: (relPath: string, rootId?: number | null) =>
      ["observatory", "subtitles", relPath, rootId] as const,
  },
} as const;
