"""Request and response models of the Custom Shows routes."""

import json
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ShowCreate(BaseModel):
    name: str = Field(min_length=1, max_length=256, description="The show's name.")
    folder: str | None = Field(
        None,
        description="The show's own folder, used as it is. Leave out to make one from the name "
        "inside a base folder.",
    )
    base_dir: str | None = Field(
        None,
        description="The base folder to make the show's folder in; leave out for the one in the "
        "settings. Not together with `folder`.",
    )

    @model_validator(mode="after")
    def _one_way_to_say_where(self):
        if (self.folder or "").strip() and (self.base_dir or "").strip():
            raise ValueError("Send folder or base_dir, not both")
        return self


class ShowFolderPreview(BaseModel):
    folder: str | None = Field(description="The full path, or null when the name cannot be used.")
    exists: bool = Field(description="Whether that folder is already there, with something in it.")
    problem: str | None = Field(description="Why the show could not be made there, in plain words.")


class ShowFolderBody(BaseModel):
    base_dir: str = Field(
        min_length=1,
        description="The base folder the show's own folder goes in. The show's name is added.",
    )
    move: bool = Field(
        True,
        description="Move the files there. Off, they are already there and the records follow.",
    )
    dry_run: bool = Field(False, description="Only report what would happen.")


class ShowFolderOut(BaseModel):
    old_folder: str
    new_folder: str
    refusal: str | None = Field(
        description="Why it cannot be done, in plain words. Without `dry_run` this is a 409."
    )
    started: bool = Field(
        False, description="A move runs now. Its progress is in the show's live stream."
    )
    files: int = Field(
        0, description="Files in the old folder: all of them move, or all of them stay there."
    )
    size: int = Field(0, description="Their size in bytes.")
    untracked_files: int = Field(
        0, description="Of those, the ones the show neither downloaded nor wrote."
    )
    untracked: list[str] = Field([], description="The first of them, by their path in the folder.")
    same_drive: bool = Field(True, description="Off, a move copies the files and checks each copy.")
    free: int = Field(0, description="Free bytes on the new folder's drive, for a move.")
    fits: bool = True
    episodes: int = Field(0, description="Not moving: episodes the show has.")
    found: int = Field(0, description="Not moving: episodes whose file is in the new folder.")
    missing: list[str] = Field([], description="Not moving: the first titles that are not there.")


class ShowDownloadOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    quality: str = "best"
    codec: str = "auto"
    download_subs: bool = False
    sub_langs: str = "en"
    impersonate: str | None = None
    embed_metadata: bool = True
    embed_chapters: bool = True


class ShowUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=256)
    folder: str | None = Field(
        None,
        description="Changing it never moves files: the show's records follow to the same places "
        "in the new folder. To move the files, use the show's folder route.",
    )
    episode_order: Literal["playlist", "upload_date", "manual"] | None = None
    write_metadata: bool | None = None
    options: ShowDownloadOptions | None = None


class ShowMoveBody(BaseModel):
    video_ids: list[int] = Field(min_length=1, description="The filed videos to move.")
    season: int | None = Field(
        None, ge=1, description="An existing season to move them to; leave out for a new one."
    )
    dry_run: bool = Field(False, description="Only report what would change.")


class ShowCutBody(BaseModel):
    video_id: int = Field(description="The video that starts a new season, with every later one.")
    dry_run: bool = Field(False, description="Only report what would change.")


class ShowReorderSeason(BaseModel):
    season: int | None = Field(
        None, ge=0, description="An existing season, or leave out for a new one."
    )
    video_ids: list[int] = Field(description="The filed videos of the season, in the order wanted.")


class ShowReorderBody(BaseModel):
    seasons: list[ShowReorderSeason] = Field(
        description="The whole layout: every filed video of the show exactly once."
    )
    remove_seasons: list[int] = Field(
        [], description="Seasons the layout leaves with no records that should be removed."
    )
    dry_run: bool = Field(False, description="Only report what would change.")


class ShowReorderOut(BaseModel):
    changed: int = Field(description="Videos that get a new season or episode number.")
    created: list[int] = Field(description="Numbers of the new seasons.")
    emptied: list[int] = Field(description="Seasons left with no records at all.")
    removed: list[int] = Field(description="Seasons removed.")


class ShowMoveOut(BaseModel):
    season: int = Field(description="The season the videos are in now.")
    moved: int
    renumbered: int = Field(description="Videos left behind that took a lower episode number.")
    sources: list[int] = Field([], description="The seasons the videos came from.")
    shifted: list[int] = Field([], description="Seasons whose later episodes took lower numbers.")
    emptied: list[int] = Field([], description="Seasons left with no records at all, removed.")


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
    season_locked: bool = Field(
        False,
        description="True when the source's season exists, so its season number can no longer "
        "change. Only filled in when one show is fetched.",
    )


class ShowOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    name: str
    folder: str
    episode_order: str
    write_metadata: bool
    options: ShowDownloadOptions = Field(default_factory=ShowDownloadOptions)
    created_at: datetime | None
    last_synced_at: datetime | None = None
    sources: list[ShowSourceOut] = []
    episode_count: int = 0
    season_count: int = 0
    held_count: int = 0
    missing_count: int = 0
    syncing: bool = False
    has_poster: bool = Field(False, description="Whether the show's poster file exists yet.")
    season_numbers_in_use: list[int] = Field(
        [],
        description="Season numbers a new fixed source cannot take: registered, on a video, "
        "or claimed by a source.",
    )

    @field_validator("options", mode="before")
    @classmethod
    def _parse_options(cls, value):
        return json.loads(value or "{}") if isinstance(value, str) else value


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
    path: str | None = Field(None, description="Where the video's file is, when it has one.")
    last_error: str | None = Field(None, description="Why a failed video failed.")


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


class ShowBulkBody(BaseModel):
    video_ids: list[int] = Field(max_length=5000, description="The videos to act on.")


class ShowSourceRemovalPreview(BaseModel):
    videos: int = Field(description="Videos that would be deleted with the source.")
    files: int = Field(description="Of those, the ones whose file is on disk.")


class ShowSectionChange(BaseModel):
    direction: Literal["on", "off"] = Field(
        description="Whether the setting is being turned on or off."
    )
    supported: bool = Field(description="False when the link has no Shorts or live tabs.")
    count: int | None = Field(
        description="On: videos of that kind the next sync would fetch, or null when the "
        "source could not be listed. Off: filed or missing videos of that kind already in the show."
    )
    held: int = Field(description="Off: videos of that kind held for review.")
    episode_ids: list[int] = Field(description="Off: the episodes counted, to pick in the list.")


class ShowSourceChangePreview(BaseModel):
    shorts: ShowSectionChange | None = Field(description="Null when Shorts is not changing.")
    live: ShowSectionChange | None = Field(description="Null when live streams is not changing.")


class ShowRemovalPreview(BaseModel):
    videos: int = Field(description="Videos the show lists, which a delete with files removes.")
    files: int = Field(description="Of those, the ones whose file is on disk.")
    folder_stays: bool = Field(
        description="True when the show folder holds files the show does not track, so it stays."
    )


class ShowBulkOut(BaseModel):
    done: list[int] = Field(description="Videos the action was applied to.")
    skipped: list[int] = Field(
        description="Videos left alone: in another state, not in this show, or refused."
    )


class ShowSyncStarted(BaseModel):
    started: bool


class ShowSyncAllOut(BaseModel):
    started: list[int]
    skipped: list[int]


class ShowSourceCreate(BaseModel):
    url: str = Field(min_length=1, description="A video, channel or playlist link.")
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


class ShowSourcesBulkBody(BaseModel):
    sources: list[ShowSourceCreate] = Field(
        min_length=1,
        max_length=100,
        description="Sources to add together. Either all are added or none; a refusal lists "
        "each bad item by its place in this list.",
    )


class ShowSourceUpdate(BaseModel):
    season_rule: Literal["fixed", "uploader", "year", "cuts"] | None = None
    season_number: int | None = Field(None, ge=1, le=999)
    hold_for_review: bool | None = None
    include_shorts: bool | None = None
    include_live: bool | None = None
    move_existing: bool = Field(
        False,
        description="With a new season number for a source whose season already exists: also "
        "renumber that season (its folder, files, NFOs and records). Off, the number of an "
        "existing season cannot change. Not a setting of the source; it is not saved.",
    )


class ShowSourceRenumberPreview(BaseModel):
    season: int | None = Field(description="The source's season now, or null when refused.")
    to: int = Field(description="The number asked for.")
    renamed: int = Field(description="Filed and missing videos whose name takes the new number.")
    files: int = Field(description="Of those, the ones whose file is on disk.")
    held: int = Field(description="Held videos: their files stay, their record takes the number.")
    records: int = Field(description="Other records (deleted, failed...) renumbered, no files.")
    refusal: str | None = Field(description="Why the season cannot be renumbered, in plain words.")


class ShowProbeBody(BaseModel):
    url: str = Field(min_length=1, description="A video, channel or playlist link.")


class ShowPlaylistOut(BaseModel):
    id: str
    title: str
    url: str


class ShowProbeOut(BaseModel):
    kind: Literal["channel", "playlist", "video"]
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
