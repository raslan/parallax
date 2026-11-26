"""The one name key Observatory matches on."""

import unicodedata


def name_key(text: str) -> str:
    """Case- and accent-insensitive form of a name: NFC, casefolded, combining marks dropped."""
    folded = unicodedata.normalize("NFC", text).casefold()
    stripped = "".join(
        c for c in unicodedata.normalize("NFKD", folded) if not unicodedata.combining(c)
    )
    return unicodedata.normalize("NFC", stripped)
