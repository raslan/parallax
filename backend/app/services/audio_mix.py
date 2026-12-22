"""Audio track rules shared by the track engine and Compress."""


def normalize_language(tag: str | None) -> str:
    """A track's language tag in lower case; "" when it has none (`und` means none)."""
    code = (tag or "").strip().lower()
    return "" if code == "und" else code
