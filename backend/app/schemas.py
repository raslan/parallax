from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel


class DuplicateCriteriaRequest(BaseModel):
    use_size: bool = True
    use_duration: bool = True
    duration_tolerance: float = 1.0
    use_resolution: bool = False
    use_content_date: bool = False
    content_date_tolerance: float = 86400.0
    date_basis: Literal["content", "modified"] = "content"
    use_orientation: bool = False
    use_bitrate: bool = False
    bitrate_tolerance_pct: float = 10.0
    use_filename: bool = False
    filename_threshold: float = 0.6
    use_byte_hash: bool = False
    use_phash: bool = True
    phash_threshold: int = 10
    phash_mode: str = "first_frame"
    phash_frames: int = 16
    use_audio: bool = False
    audio_threshold: float = 0.9
    # Shared-audio matching (the browser's "Min shared" is audio_threshold; these two change
    # what the server measures, so they are part of the Extract request).
    # Below ~65% unrelated music starts to count as "the same audio" (measured on real files).
    audio_similarity: float = Field(default=0.75, ge=0.65, le=0.95)
    audio_min_stretch: float = Field(default=10.0, ge=0.0, le=3600.0)


class AudioDuplicateCriteriaRequest(BaseModel):
    """The audio Duplicates page's criteria; the defaults mirror the page's own."""

    use_size: bool = False
    use_duration: bool = True
    duration_tolerance: float = 2.0
    use_content_date: bool = False
    content_date_tolerance: float = 60.0
    date_basis: Literal["content", "modified"] = "content"
    use_audio: bool = True
    audio_threshold: float = 0.85
    # Below ~65% unrelated music starts to count as "the same audio" (measured on real files).
    audio_similarity: float = Field(default=0.75, ge=0.65, le=0.95)
    audio_min_stretch: float = Field(default=10.0, ge=0.0, le=3600.0)


class LibraryRead(BaseModel):
    id: int
    name: str
    path: str
    created_at: datetime
    last_scanned_at: datetime | None = None
    file_count: int = 0

    model_config = {"from_attributes": True}


class JobRead(BaseModel):
    id: int
    type: str
    status: str
    library_id: int | None = None
    progress: float
    total_files: int
    processed_files: int
    current_file: str | None = None
    error: str | None = None
    settings: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None

    model_config = {"from_attributes": True}


class DeleteDuplicatesRequest(BaseModel):
    file_ids: list[int]


class ImageLibraryRead(BaseModel):
    id: int
    name: str
    path: str
    created_at: datetime
    last_scanned_at: datetime | None = None
    image_count: int = 0

    model_config = {"from_attributes": True}


class ImageDetectionRead(BaseModel):
    id: int
    image_id: int
    label: str
    confidence: float
    bbox_json: str | None = None

    model_config = {"from_attributes": True}


class ImageRead(BaseModel):
    id: int
    library_id: int
    path: str
    filename: str
    extension: str
    size: int
    width: int | None = None
    height: int | None = None
    exif_date: float | None = None
    exif_gps: str | None = None
    exif_camera: str | None = None
    file_mtime: float | None = None
    status: str
    scan_error: str | None = None
    scanned_at: datetime | None = None
    created_at: datetime
    has_thumbnail: bool = False
    detections: list[ImageDetectionRead] = []

    model_config = {"from_attributes": True}


class LiveClipsRequest(BaseModel):
    ids: list[int] = Field(max_length=500, description="Image ids to look up, at most 500")


class LiveClip(BaseModel):
    clip_name: str = Field(description="File name of the paired clip, beside the photo")
    clip_size: int = Field(description="Size of the clip in bytes")
    shared: bool = Field(
        description="Another photo in the folder uses this clip, so it stays when this one goes"
    )


class LiveClipsResponse(BaseModel):
    clips: dict[int, LiveClip] = Field(
        description="The paired clip of each image that has one, keyed by image id"
    )


class ImageScanRequest(BaseModel):
    run_phash: bool = True
    run_nudenet: bool = True
    reset: bool = False


class GalleryOptions(BaseModel):
    baseDir: str = ""
    maxParallel: int = Field(default=2, ge=1, le=5)
    retries: int = Field(default=3, ge=0, le=20)
    httpTimeout: int = Field(default=30, ge=1, le=600)
    typeVideo: bool = True
    typeAudio: bool = False
    typeImage: bool = False
    typeAny: bool = False
    maxSizeValue: float | None = Field(default=None, ge=0)
    maxSizeUnit: Literal["K", "M", "G", "T"] = "M"
    minSizeValue: float | None = Field(default=None, ge=0)
    minSizeUnit: Literal["K", "M", "G", "T"] = "M"
    stopAfterExisting: int | None = Field(default=None, ge=1)
    useArchive: bool = True
    archivePath: str = ""
    range: str = ""
    browser: str = ""
    userAgent: str = ""
    limitRate: str = ""
    sleepRequest: str = ""
    filenameTemplate: str = ""
    extraArgs: str = ""
    inputMode: Literal["paste", "file"] = "paste"
    urlList: str = Field(default="default", max_length=64)
    # yt-dlp (ytdl backend) options — same vocabulary as the Downloads page.
    ytAudioOnly: bool = False
    ytQuality: Literal["best", "2160", "1440", "1080", "720", "480", "360"] = "best"
    ytCodec: str = "auto"  # video: auto/h264/hevc/av1/vp9 · audio: mp3/m4a/opus
    ytConcurrentFragments: int = Field(default=4, ge=1, le=64)
    ytDownloadSubs: bool = False
    ytSubLangs: str = "en"
    ytImpersonate: str = ""
    ytRefererMode: Literal["none", "site", "url", "custom"] = "none"
    ytReferer: str = ""
    ytThrottledRateValue: str = Field(default="", pattern=r"^(\d+\.?\d*|\.\d+)?$")
    ytThrottledRateUnit: Literal["K", "M", "G"] = "M"
    ytExtraArgs: str = ""


class GalleryListTypes(BaseModel):
    """Per-URL-list content-type override: the four `GalleryOptions.type*` flags, atomically."""

    typeVideo: bool = True
    typeAudio: bool = False
    typeImage: bool = False
    typeAny: bool = False


class GalleryListDir(BaseModel):
    """Per-URL-list base directory override; an empty value is rejected, never stored."""

    baseDir: str = ""


class GalleryEnqueueRequest(BaseModel):
    urls: list[str] = []
    cookies: str = ""


class ClearGalleriesRequest(BaseModel):
    statuses: list[str]


class UrlFileBody(BaseModel):
    text: str = ""


class UrlListRename(BaseModel):
    name: str


class AudioLibraryRead(BaseModel):
    id: int
    name: str
    path: str
    created_at: datetime
    last_scanned_at: datetime | None = None
    file_count: int = 0

    model_config = {"from_attributes": True}


class OrganizeRoot(BaseModel):
    root: str | None = None


class OrganizeRootBody(BaseModel):
    path: str


class OrganizeCounts(BaseModel):
    files: int = 0
    images: int = 0
    videos: int = 0
    audio: int = 0
    other: int = 0
    bytes: int = 0


class OrganizeScanState(BaseModel):
    status: Literal["idle", "running", "done", "error"]
    folders_scanned: int
    root: str | None = None


class OrganizeCrumb(BaseModel):
    name: str
    path: str


class OrganizeSubfolder(BaseModel):
    name: str
    path: str
    direct: OrganizeCounts
    total: OrganizeCounts


class OrganizeFolder(BaseModel):
    path: str
    name: str
    parent: str | None = None
    breadcrumbs: list[OrganizeCrumb]
    direct: OrganizeCounts
    total: OrganizeCounts
    subfolders: list[OrganizeSubfolder]


class OrganizeFile(BaseModel):
    name: str
    path: str
    kind: Literal["image", "video", "audio", "other"]
    size: int
    mtime: float


class OrganizeDeleteBody(BaseModel):
    # The client sends chunks of 500; the cap bounds one synchronous request.
    paths: list[str] = Field(max_length=5000)


class OrganizeDeleteFailure(BaseModel):
    path: str
    error: str


class OrganizeDeleteResult(BaseModel):
    deleted: list[str]
    failed: list[OrganizeDeleteFailure]
    empty_folders: list[str]


class OrganizeMoveBody(BaseModel):
    folder: str  # the open folder; every path must be a direct file of it
    paths: list[str] = Field(max_length=20000)
    name: str  # new (or existing) subfolder of ``folder``


class OrganizeMoveResult(BaseModel):
    folder: str
    moved: list[str]  # original paths of the files that moved
    failed: list[OrganizeDeleteFailure]


class OrganizeMoveToFolderBody(BaseModel):
    folder: str  # the open folder; every path must be a direct file of it
    paths: list[str] = Field(max_length=20000)
    destination: str  # an existing folder inside the root


class OrganizeRenameItem(BaseModel):
    path: str
    name: str  # the new file name (a single component, extension included)


class OrganizeRenameBody(BaseModel):
    folder: str  # the open folder; every path must be a direct file of it
    items: list[OrganizeRenameItem] = Field(max_length=20000)


class OrganizeRenamed(BaseModel):
    path: str
    new_path: str


class OrganizeRenameResult(BaseModel):
    renamed: list[OrganizeRenamed]
    failed: list[OrganizeDeleteFailure]


class OrganizeRenameFolderBody(BaseModel):
    path: str
    name: str


class OrganizeRenameFolderResult(BaseModel):
    path: str


class OrganizeDeleteFolderBody(BaseModel):
    path: str
    only_if_empty: bool = False  # rmdir, 409 if the folder gained entries


class OrganizeDetailsBody(BaseModel):
    paths: list[str]


class OrganizeDetails(BaseModel):
    duration: float | None
    width: int | None
    height: int | None
    codec: str | None
    bitrate: int | None


class OrganizeStreamBody(BaseModel):
    path: str
    plays_hev1: bool = True


class OrganizeTagsBody(BaseModel):
    paths: list[str]
    # False: values longer than 500 characters are cut and flagged (for lists and columns).
    full: bool = False


class OrganizeTagInfo(BaseModel):
    fields: dict[str, str]
    raw: dict[str, str]
    streams: list[str]
    truncated: bool


class OrganizeTagsResult(BaseModel):
    tags: dict[str, OrganizeTagInfo | None]


# A canonical field, ``gps`` (images, clear only), or ``raw:<tag name>`` for any other tag.
_TAG_FIELD = (
    r"^(?:title|description|synopsis|comment|artist|album|album_artist|genre|date|track"
    r"|copyright|keywords|gps|raw:.{1,100})$"
)
# 30,000 characters keeps one value inside the operating system's per-argument limit.
_TAG_VALUE_MAX = 30_000


class OrganizeTagsPlanBody(BaseModel):
    paths: list[str]


class OrganizeTagPlan(BaseModel):
    # Whether the file's tags can be written, and how: in place, or by rewriting a copy.
    writable: bool
    how: Literal["in_place", "rewrite"] | None
    reason: str | None
    # Canonical fields (and ``raw:<name>`` tags the file already has) that can be edited.
    fields: list[str]
    bytes_needed: int
    # A caution to show beside how it is written, e.g. that some tags may not survive.
    note: str | None
    can_add_raw: bool


class OrganizeTagsPlanResult(BaseModel):
    plans: dict[str, OrganizeTagPlan]
    free_bytes: dict[str, int]


class OrganizeTagEdit(BaseModel):
    path: str
    # Field -> new value; null clears it.
    set: dict[
        Annotated[str, StringConstraints(pattern=_TAG_FIELD)],
        Annotated[str, StringConstraints(max_length=_TAG_VALUE_MAX)] | None,
    ]


class OrganizeTagsApplyBody(BaseModel):
    items: list[OrganizeTagEdit] = Field(max_length=20)


class OrganizeTagResult(BaseModel):
    status: Literal["written", "failed"]
    # What went wrong, in plain words; empty when written.
    message: str


class OrganizeTagsApplyResult(BaseModel):
    results: dict[str, OrganizeTagResult]


class OrganizeDetailsResult(BaseModel):
    details: dict[str, OrganizeDetails | None]


# --- Image upscale ---------------------------------------------------------


class UpscaleStartRequest(BaseModel):
    file_ids: list[int]
    tier: Literal["fast", "sharp", "natural"]
    scale: Literal[1, 2, 4]
    # Percent of the original size to resize to *before* the model (100 = off); the model then runs
    # at its native scale, so the output is `prescaled × native`. Any value from 10 to 100 works.
    prescale: int = Field(100, ge=10, le=100)
    # True: the new file takes the original's path. The original then goes to `_originals/image/`
    # (restorable) when `keep_original`, or is overwritten when not.
    replace: bool = False
    keep_original: bool = True
    force_cpu: bool = False


class UpscaleSkipped(BaseModel):
    id: int
    reason: str


class UpscaleStartResponse(BaseModel):
    job_id: int
    skipped: list[UpscaleSkipped]


class UpscaleTierRead(BaseModel):
    id: str
    label: str
    scale: int
    speed: Literal["fast", "slow"]
    hint: str
    scales: list[int]


class UpscaleTiersResponse(BaseModel):
    tiers: list[UpscaleTierRead]
    gpu_available: bool


class ImageCompressEstimateRequest(BaseModel):
    file_ids: list[int] = Field(description="Images to estimate; must not be empty.")
    format: Literal["same", "jpeg", "webp", "png"] = Field(
        description="Output format; `same` keeps JPEG, WebP and PNG as they are."
    )
    quality: int = Field(ge=1, le=100, description="Encoder quality, 1 to 100.")
    max_resolution: int | None = Field(
        None, ge=1, description="Cap on the short side in pixels, or null for no cap."
    )
    strip_metadata: bool = Field(
        False, description="Drop EXIF, keeping the colour profile. XMP is never kept."
    )


class ImageCompressSample(BaseModel):
    id: int = Field(description="Image ID that was encoded.")
    group: str = Field(description="Input format group (lowercase extension, jpg and heic merged).")
    size_in: int = Field(description="Original size in bytes.")
    size_out: int = Field(description="Size in bytes of the in-memory result.")


class ImageCompressGroupEstimate(BaseModel):
    sampled: int = Field(description="Files of this group that were encoded successfully.")
    files: int = Field(description="Files of this group in the selection.")
    size_in: int = Field(description="Original bytes of the sampled files only.")
    size_out: int = Field(description="Result bytes of the sampled files only.")
    estimated: bool = Field(description="True when there are enough samples to extrapolate.")


class ImageCompressEstimateResponse(BaseModel):
    samples: list[ImageCompressSample]
    groups: dict[str, ImageCompressGroupEstimate]
    budget_exhausted: bool = Field(description="True when sampling stopped at the time budget.")


class ImageCompressStartRequest(BaseModel):
    file_ids: list[int] = Field(
        description="Images to compress; all in one library, must not be empty."
    )
    format: Literal["same", "jpeg", "webp", "png"] = Field(
        description="Output format; `same` keeps JPEG, WebP and PNG as they are."
    )
    quality: int = Field(ge=1, le=100, description="Encoder quality, 1 to 100.")
    max_resolution: int | None = Field(
        None, ge=1, description="Cap on the short side in pixels, or null for no cap."
    )
    strip_metadata: bool = Field(
        False, description="Drop EXIF, keeping the colour profile. XMP is never kept."
    )
    keep_original: bool = Field(
        True,
        description=(
            "Move the original to Originals instead of overwriting it. Restoring it "
            "from Originals puts it back in place of the new file."
        ),
    )
    live_photos: Literal["keep_clip", "skip", "remove_motion"] = Field(
        "keep_clip",
        description=(
            "What to do with a Live Photo: keep its clip (needs a JPEG result with metadata "
            "kept), skip the photo, or remove the motion part."
        ),
    )


class ImageCompressSkipped(BaseModel):
    id: int = Field(description="Image ID that will not be compressed.")
    reason: str = Field(description="Plain-English reason it was left out.")


class ImageCompressStartResponse(BaseModel):
    job_id: int = Field(description="The queued compress job.")
    skipped: list[ImageCompressSkipped] = Field(
        description="Images left out before the job started."
    )


class ObsModel(BaseModel):
    """Observatory bodies and results are camelCase on the wire (the app's own JSON)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


_LIBRARY_FIELD = Field(description="The library: a folder added in Settings (its id).")


class ObsSubtitleTrack(ObsModel):
    lang: str = Field(description="Language code, or 'und' when the file name has none.")
    label: str = Field(description="What a player shows, such as 'English (hearing impaired)'.")
    hearing_impaired: bool
    machine_made: bool = Field(description="Generated or machine-translated.")
    url: str = Field(description="Where the track is served as WebVTT.")


class ObsCacheCleared(ObsModel):
    removed: int = Field(description="How many cached files were deleted.")


class ObsFavoriteItem(ObsModel):
    path: str = Field(description="The file's path from the library's top, `/`-separated.")
    created_at: datetime = Field(description="When it was starred.")


class ObsAliasItem(ObsModel):
    folder: str = Field(description="A folder's path from the library's top, \"\" for the top.")
    name: str


class ObsCoverItem(ObsModel):
    folder: str
    path: str | None = Field(description="The picked file, or null for the automatic cover.")
    color: str | None = Field(description="`#rrggbb` of the picked cover, when known.")


class ObsUserData(ObsModel):
    favorites: list[ObsFavoriteItem] = Field(description="Newest first.")
    aliases: list[ObsAliasItem]
    covers: list[ObsCoverItem]


class ObsFavoriteBody(ObsModel):
    library: int = _LIBRARY_FIELD
    path: str
    on: bool


class ObsFavoriteOut(ObsModel):
    path: str
    favorite: bool


class ObsAliasBody(ObsModel):
    library: int = _LIBRARY_FIELD
    folder: str
    name: str | None = Field(default=None, max_length=120)


class ObsCoverBody(ObsModel):
    library: int = _LIBRARY_FIELD
    folder: str
    path: str | None = None


class ObsColorOut(ObsModel):
    color: str | None = Field(description="`#rrggbb`, or null when the picture cannot be read.")


class ObsStreamBody(ObsModel):
    library: int = _LIBRARY_FIELD
    path: str = Field(description="The video's path, relative to its folder.")
    plays_hev1: bool = Field(
        True, description="Whether the asking browser can play HEVC tagged hev1 in an MP4."
    )


class ShowCreate(BaseModel):
    name: str = Field(min_length=1, max_length=256, description="The show's name.")
    folder: str | None = Field(
        None, description="A folder of its own; leave out to use the base folder plus the name."
    )


class ShowUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=256)
    folder: str | None = Field(None, description="Changing it never moves files.")
    episode_order: Literal["playlist", "upload_date", "manual"] | None = None
    write_metadata: bool | None = None


class ShowSourceOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    show_id: int
    position: int
    url: str
    kind: str
    title: str
    season_rule: str
    season_number: int
    hold_for_review: bool
    include_shorts: bool
    include_live: bool
    first_sync_mode: str
    first_sync_value: str | None
    first_synced_at: datetime | None


class ShowOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    name: str
    folder: str
    episode_order: str
    write_metadata: bool
    created_at: datetime | None
    last_synced_at: datetime | None = None
    sources: list[ShowSourceOut] = []
    episode_count: int = 0
    season_count: int = 0
    held_count: int = 0
    missing_count: int = 0
    syncing: bool = False


class ShowEpisodeOut(BaseModel):
    id: int
    video_id: str
    title: str
    uploader: str | None
    upload_date: str | None
    duration: float | None
    thumbnail_url: str | None
    season: int | None
    season_title: str | None
    episode: int | None
    state: str
    source_id: int | None


class ShowApproveBody(BaseModel):
    season: int | None = Field(None, ge=1, le=9999, description="Leave out to keep the proposal.")
    episode: int | None = Field(None, ge=1, le=99999, description="Leave out to keep the proposal.")


class ShowApproveAllBody(BaseModel):
    video_ids: list[int] | None = Field(
        None, description="Only these held videos; leave out for every held video."
    )


class ShowApproveAllOut(BaseModel):
    approved: int
    skipped: list[int] = Field(description="Held videos that could not be filed; they stay held.")


class ShowSyncStarted(BaseModel):
    started: bool


class ShowSyncAllOut(BaseModel):
    started: list[int]
    skipped: list[int]


class ShowSourceCreate(BaseModel):
    url: str = Field(min_length=1, description="A channel or playlist link.")
    season_rule: Literal["fixed", "uploader", "year", "cuts"] = "fixed"
    season_number: int = Field(1, ge=1, le=999, description="Used by the fixed rule.")
    hold_for_review: bool = False
    include_shorts: bool = False
    include_live: bool = False
    first_sync_mode: Literal["all", "latest", "from_video"] = "all"
    first_sync_value: str | None = Field(
        None, description="How many for latest, the video's id for from_video."
    )

    @model_validator(mode="after")
    def _first_sync_value_fits_mode(self):
        value = (self.first_sync_value or "").strip()
        if self.first_sync_mode == "latest" and not (value.isdigit() and int(value) > 0):
            raise ValueError("Latest needs a number of videos")
        if self.first_sync_mode == "from_video" and not value:
            raise ValueError("Pick the video to start at")
        self.first_sync_value = value or None if self.first_sync_mode != "all" else None
        return self


class ShowSourceUpdate(BaseModel):
    season_rule: Literal["fixed", "uploader", "year", "cuts"] | None = None
    season_number: int | None = Field(None, ge=1, le=999)
    hold_for_review: bool | None = None
    include_shorts: bool | None = None
    include_live: bool | None = None


class ShowProbeBody(BaseModel):
    url: str = Field(min_length=1, description="A channel or playlist link.")


class ShowPlaylistOut(BaseModel):
    id: str
    title: str
    url: str


class ShowProbeOut(BaseModel):
    kind: Literal["channel", "playlist"]
    id: str
    title: str
    playlists: list[ShowPlaylistOut]
    supports_sections: bool = Field(description="Whether the site has Shorts and live tabs.")


class ShowVideosBody(BaseModel):
    url: str = Field(min_length=1)
    shorts: bool = False
    live: bool = False


class ShowVideoOut(BaseModel):
    video_id: str
    title: str | None
    duration: float | None
    thumbnail: str | None
    uploader: str | None
    section: Literal["videos", "shorts", "live"]


class ShowsSettings(BaseModel):
    base_dir: str = Field(min_length=1, description="The folder new shows are created in.")
