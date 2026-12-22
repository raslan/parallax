"""Audio track rules shared by the track engine and Compress."""


def normalize_language(tag: str | None) -> str:
    """A track's language tag in lower case; "" when it has none (`und` means none)."""
    code = (tag or "").strip().lower()
    return "" if code == "und" else code


def track_title(tags: dict | None) -> str | None:
    """A track's title from its stream tags. MP4 and MOV hand it back as `name`."""
    lowered = {str(k).lower(): v for k, v in (tags or {}).items()}
    return lowered.get("title") or lowered.get("name")


def normalize_title(title: str | None) -> str:
    return (title or "").strip()
