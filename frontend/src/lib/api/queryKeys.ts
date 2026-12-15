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
import type { ObsFolderOptions } from "@/types/observatory";

export const qk = {
  // ── auth (who is signed in; drives AuthGate) ──
  auth: () => ["auth"] as const,

  stats: () => ["stats"] as const,
  statsSummary: (days: number) => ["stats", "summary", days] as const,
  statsTimeseries: (bucket: string, days: number) => ["stats", "timeseries", bucket, days] as const,
  statsBreakdown: (by: string, days: number) => ["stats", "breakdown", by, days] as const,

  libraryFolders: () => ["library-folders"] as const,
  libraryFolderPreview: (path: string) => ["library-folders", "preview", path] as const,
  catalogue: (folderId: number, kind: CatalogueKind) => ["catalogue", folderId, kind] as const,

  libraries: () => ["libraries"] as const,
  libraryStats: () => ["libraries", "stats"] as const,
  libraryLeftovers: (id: number) => ["libraries", id, "leftovers"] as const,
  libraryBrowse: (id: number, path = "", sortBy = "", sortDir = "") =>
    ["libraries", id, "browse", path, sortBy, sortDir] as const,

  imageLibraries: () => ["image-libraries"] as const,
  imageLibraryLeftovers: (id: number) => ["image-libraries", id, "leftovers"] as const,

  audioLibraries: () => ["audio-libraries"] as const,
  audioLibraryLeftovers: (id: number) => ["audio-libraries", id, "leftovers"] as const,
  audioFiles: (libraryId: number) => ["audio-files", libraryId] as const,
  // Under audioFiles, so invalidating a library's files refreshes this too.
  audioAboveTarget: (libraryId: number, codec: string, kbps: number) =>
    ["audio-files", libraryId, "above-target", codec, kbps] as const,
  audioCompressCodecs: () => ["audio-compress", "codecs"] as const,
  audioOriginals: (libraryId?: number) =>
    libraryId === undefined
      ? (["audio-originals"] as const)
      : (["audio-originals", libraryId] as const),

  files: (params?: unknown) =>
    params === undefined ? (["files"] as const) : (["files", params] as const),

  images: (params?: unknown) =>
    params === undefined ? (["images"] as const) : (["images", params] as const),
  imageQuarantined: () => ["images", "quarantined"] as const,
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
  imageDuplicates: (libraryId: number, params?: unknown) =>
    params === undefined
      ? (["image-duplicates", libraryId] as const)
      : (["image-duplicates", libraryId, params] as const),

  jobs: () => ["jobs"] as const,
  job: (id: number) => ["jobs", id] as const,
  jobLogs: (id: number) => ["jobs", id, "logs"] as const,

  duplicateFiles: (libraryId: number) => ["duplicate-files", libraryId] as const,

  cleanupFiles: (libraryId: number) => ["cleanup", libraryId] as const,

  originals: (libraryId?: number) =>
    libraryId === undefined ? (["originals"] as const) : (["originals", libraryId] as const),

  downloads: () => ["downloads"] as const,

  organizeRoot: () => ["organize", "root"] as const,
  organizeScan: () => ["organize", "scan"] as const,
  /** No path = the prefix of every folder listing (for invalidate/remove). */
  organizeFolder: (path?: string) =>
    path === undefined
      ? (["organize", "folder"] as const)
      : (["organize", "folder", path] as const),
  organizeFiles: (path?: string) =>
    path === undefined ? (["organize", "files"] as const) : (["organize", "files", path] as const),
  /** One file's full (uncapped) tags, read when the info panel shows it. */
  organizeTags: (path: string) => ["organize", "tags", path] as const,
  /** Whether and how each of these files' tags can be written (no argument = every plan). */
  organizeTagPlan: (paths?: string[]) =>
    paths === undefined
      ? (["organize", "tag-plan"] as const)
      : (["organize", "tag-plan", paths] as const),

  galleryOptions: () => ["galleries", "options"] as const,
  galleryDlInfo: () => ["gallery-dl", "info"] as const,
  galleryYtdlImpersonateTargets: () => ["gallery-dl", "ytdl-impersonate-targets"] as const,
  galleryArchive: () => ["galleries", "archive"] as const,
  galleryUrlLists: () => ["galleries", "urllists"] as const,
  galleryUrlList: (name: string) => ["galleries", "urllists", name] as const,
  galleryListTypes: (name: string) => ["galleries", "urllists", name, "types"] as const,
  galleryListDir: (name: string) => ["galleries", "urllists", name, "dir"] as const,

  settings: () => ["settings"] as const,

  subtitlePacks: () => ["subtitle-packs"] as const,
  speechModels: () => ["speech-models"] as const,
  hardware: () => ["hardware"] as const,

  models: () => ["models"] as const,
  modelActiveDownload: () => ["models", "active-download"] as const,

  ytdlpInfo: () => ["ytdlp", "info"] as const,
  ytdlpImpersonateTargets: () => ["ytdlp", "impersonate-targets"] as const,

  compressCodecs: () => ["compress", "codecs"] as const,
  compressResolutions: () => ["compress", "resolutions"] as const,
  compressAudioOptions: () => ["compress", "audio-options"] as const,
  compressEncoderFamilies: () => ["compress", "encoder-families"] as const,
  compressFiles: (libraryId: number) => ["compress", "files", libraryId] as const,

  toolboxFiles: (libraryId: number) => ["toolbox", "files", libraryId] as const,

  spliceFiles: (libraryId: number) => ["splice", "files", libraryId] as const,
  splicePreflight: (ids: number[], referenceId: number | null, name: string, codec: string) =>
    ["splice", "preflight", ids.join(","), referenceId, name, codec] as const,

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

  identifyFiles: (libraryId: number) => ["identify", "files", libraryId] as const,
  identifyEpisodes: (tmdbId: number) => ["identify", "episodes", tmdbId] as const,
  identifySeason: (tmdbId: number, season: number) =>
    ["identify", "episodes", tmdbId, season] as const,

  observatory: {
    all: () => ["observatory"] as const,
    roots: () => ["observatory", "roots"] as const,
    removedRoots: () => ["observatory", "removedRoots"] as const,
    // The root id is the LAST element of each key (null or undefined while no library is chosen yet), so the kind
    // stays at index 1 and the path at index 2, which the favorite patching relies on.
    folder: (path?: string, opts?: ObsFolderOptions, rootId?: number | null) =>
      path === undefined
        ? (["observatory", "folder"] as const)
        : (["observatory", "folder", path, opts ?? {}, rootId] as const),
    search: (q: string, rootId?: number | null) => ["observatory", "search", q, rootId] as const,
    favorites: (rootId?: number | null) => ["observatory", "favorites", rootId] as const,
    favoriteFolders: (rootId?: number | null) =>
      ["observatory", "favoriteFolders", rootId] as const,
    allFiles: (
      kind: string | undefined,
      sort: string,
      dir: string | undefined,
      rootId?: number | null,
    ) => ["observatory", "allFiles", kind, sort, dir, rootId] as const,
    peaks: (relPath: string, rootId?: number | null, size?: number, mtime?: number) =>
      ["observatory", "peaks", relPath, rootId, size, mtime] as const,
    liveClip: (relPath: string, rootId?: number | null) =>
      ["observatory", "liveClip", relPath, rootId] as const,
    subtitles: (relPath: string, rootId?: number | null) =>
      ["observatory", "subtitles", relPath, rootId] as const,
  },
} as const;
