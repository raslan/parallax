"""What a link to one video may become: a source of its own, unless the show already has it."""

from sqlalchemy.orm import Session

from app.models.show import Show, ShowVideo, ShowVideoState
from app.services.show_listing import Probe

ALREADY_VIDEO = "This show already has that video"


def refusal(db: Session, show: Show, found: Probe, rule: str) -> tuple[int, str] | None:
    """(status, why) a single video cannot become a source, or None. Any record of the video
    blocks it, so a video the owner deleted or rejected is never fetched again by a source."""
    if found.kind != "video":
        return None
    if rule != "fixed":
        return 400, "A single video goes into one season: pick a season number."
    state = db.query(ShowVideo.state).filter_by(show_id=show.id, video_id=found.id).scalar()
    if state in (ShowVideoState.DELETED, ShowVideoState.REJECTED):
        return 409, "You removed or rejected that video from this show earlier, so it stays out."
    return (409, ALREADY_VIDEO) if state is not None else None
