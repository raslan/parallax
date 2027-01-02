"""What a sync tells the user: why a video failed, the live queue, and the summary at the end."""

import json
import re
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowVideo, ShowVideoState
from app.services.common import now
from app.services.download_common import is_rate_limited

KEPT = "It is downloaded and kept, and the next sync files it."
STOPPED = "The sync was stopped before this video was downloaded."
LIMITED = (
    "Not downloaded yet, because the site limited this connection. The next sync tries it again."
)
_NO_REASON = "The download did not finish."
_LONGEST = 400

_GONE_FOR_GOOD = (
    (("private video", "this video is private"), "The video is private."),
    (("members-only", "members only", "join this channel"), "The video is for members only."),
    (
        ("account associated with this video has been terminated", "account has been terminated"),
        "The channel's account was terminated.",
    ),
    (("has been removed", "removed by the uploader"), "The video was removed."),
    (("video unavailable", "no longer available"), "The video is unavailable."),
)

# Geo-blocks read "Video unavailable" too, yet clear after a region or VPN change.
_MAY_CLEAR = ("country", "region", "location", "geo")

_ABOUT_THE_TOOL = re.compile(
    r"[^.;]*(?:https?://)?github\.com/yt-dlp\S*.*|[^.;]*please report this issue.*",
    re.IGNORECASE,
)


def _error_lines(error: str | None) -> list[str]:
    """Only the downloader's ERROR lines, as its warnings say nothing about the video."""
    return [ln.strip() for ln in (error or "").splitlines() if ln.lstrip().startswith("ERROR")]


def permanent_reason(error: str | None) -> str | None:
    """Why a download error means the video can never be had, or None for a passing failure."""
    text = " ".join(_error_lines(error)).lower()
    # A rate limit reads "Video unavailable" too.
    if is_rate_limited(error) or any(w in text for w in _MAY_CLEAR):
        return None
    for patterns, reason in _GONE_FOR_GOOD:
        if any(p in text for p in patterns):
            return reason
    return None


def site_name(url: str) -> str:
    host = (urlsplit(url).hostname or "The site").removeprefix("www.")
    return "YouTube" if host == "youtu.be" or host.endswith("youtube.com") else host


def failure_reason(error: str | None) -> str:
    """A failed download's own words, without the tool's name or its bug-report text."""
    lines = _error_lines(error) or [
        ln.strip()
        for ln in (error or "").splitlines()
        if ln.strip() and not re.match(r"\[yt-dlp [^\]]*\] exited with code", ln.strip())
    ]
    if not lines:
        return _NO_REASON
    text = re.sub(r"^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?", "", lines[-1])
    text = _ABOUT_THE_TOOL.sub("", text).strip()
    text = re.sub(r"^\[parallax\] ", "", text)
    text = re.sub(r"^yt-dlp not found", "The downloader was not found", text)
    text = re.sub(r"yt-dlp", "the downloader", text, flags=re.IGNORECASE)
    return text[:_LONGEST] or _NO_REASON


def filing_reason(error: Exception) -> str:
    first = (str(error).splitlines() or [""])[0][:_LONGEST] or type(error).__name__
    if isinstance(error, OSError):
        return (
            f"The file could not be moved into the show folder: {error.strerror or first}. {KEPT}"
        )
    return f"This video could not be added to the show: {first}. {KEPT}"


_SETTLED = {
    ShowVideoState.FAILED: "failed",
    ShowVideoState.SKIPPED: "unavailable",
    ShowVideoState.HELD: "held",
}
_IN_FLIGHT = {
    DownloadStatus.RUNNING: "downloading",
    DownloadStatus.COMPLETED: "downloaded",
    DownloadStatus.FAILED: "failed",
    DownloadStatus.CANCELLED: "failed",
}


def _queue_state(state: str, download: str | None) -> str:
    if state == ShowVideoState.DOWNLOADING:
        return _IN_FLIGHT.get(download or "", "waiting")
    return _SETTLED.get(state, "filed")


def queue(db: Session, video_ids: list[int]) -> tuple[list[dict], list[dict]]:
    """Every video of a run with its state, and the running ones with their progress."""
    rows = (
        db.query(ShowVideo, Download)
        .outerjoin(Download, Download.id == ShowVideo.download_id)
        .filter(ShowVideo.id.in_(video_ids))
    )
    found = {v.id: (v, d) for v, d in rows}
    videos: list[dict] = []
    running: list[dict] = []
    for v, d in (found[i] for i in video_ids if i in found):
        state = _queue_state(v.state, d.status if d else None)
        if state == "failed" and v.last_error == LIMITED:
            state = "waiting"
        reason = v.last_error if state in ("failed", "unavailable") else None
        videos.append({"id": v.id, "title": v.title, "state": state, "reason": reason})
        if state == "downloading" and d is not None:
            running.append(
                {
                    "id": v.id,
                    "title": v.title,
                    "progress": d.progress or 0.0,
                    "speed": d.speed,
                    "eta": d.eta,
                }
            )
    return videos, running


def open_summary(show: Show, video_ids: list[int]) -> None:
    """Notes which videos the run is about, so a restart can still say what became of them."""
    show.last_sync = json.dumps({"video_ids": video_ids})


def interrupted(show: Show) -> list[int] | None:
    """The videos of a run that never closed its summary, or None."""
    return json.loads(show.last_sync or "{}").get("video_ids")


def close_summary(
    db: Session,
    show: Show,
    video_ids: list[int],
    errors: list[str],
    stopped: bool = False,
    limited_by: str | None = None,
) -> None:
    """`limited_by` is the site that refused the connection, which ended the run early."""
    videos, _ = queue(db, video_ids)

    def named(state: str) -> list[dict]:
        return [
            {"id": v["id"], "title": v["title"], "reason": v["reason"]}
            for v in videos
            if v["state"] == state
        ]

    show.last_sync = json.dumps(
        {
            "finished_at": now().isoformat(),
            "added": sum(1 for v in videos if v["state"] == "filed"),
            "held": sum(1 for v in videos if v["state"] == "held"),
            "failed": named("failed"),
            "unavailable": named("unavailable"),
            "waiting": sum(1 for v in videos if v["state"] == "waiting"),
            "limited_by": limited_by,
            "errors": errors,
            "stopped": stopped,
        }
    )


def summary(db: Session, show_id: int) -> dict | None:
    """What the last finished sync did, kept with the show until the next one."""
    text = db.query(Show.last_sync).filter(Show.id == show_id).scalar()
    found = json.loads(text) if text else {}
    # One an older version wrote lacks the newer fields.
    return {"waiting": 0, "limited_by": None} | found if "finished_at" in found else None
