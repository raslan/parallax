"""The one name key Observatory matches on, and the one "is this inside that folder" test."""

import unicodedata

from sqlalchemy import and_, or_, true


def name_key(text: str) -> str:
    """Case- and accent-insensitive form of a name: NFC, casefolded, combining marks dropped."""
    folded = unicodedata.normalize("NFC", text).casefold()
    stripped = "".join(
        c for c in unicodedata.normalize("NFKD", folded) if not unicodedata.combining(c)
    )
    return unicodedata.normalize("NFC", stripped)


def under(column, rel: str):
    """`column` is the folder `rel` or a path beneath it (everything, for the root ""). A range,
    not LIKE: it is case-sensitive and uses the index ("rel0" is the first string after every
    "rel/...")."""
    if rel == "":
        return true()
    return or_(column == rel, and_(column >= rel + "/", column < rel + "0"))
