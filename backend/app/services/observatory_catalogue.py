"""Observatory's read side: folder views, search, favorites and the user-data writes that need
the catalogue (a cover must be a real file in the folder). Pure database work, no filesystem.

Everything is keyed by the relative paths of `observatory_user_data.normalize_rel`. A folder is
"known" when any entry (missing or not) sits in it or beneath it, or it is the root. Counts
include missing entries, since they are still listed (dimmed).

Search matches `observatory_keys.name_key` (case- and accent-insensitive) of both the query and
the name, files by `LIKE` on the stored `obs_entry.name_key`, folders by alias or folder name.
"""

import re
from collections import defaultdict
from dataclasses import dataclass, field

from sqlalchemy import and_, case, func, or_, select, true
from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover
from app.services import observatory_user_data as ud
from app.services.observatory_keys import name_key
from app.services.observatory_meta import get_meta, reset_catalogue
from app.services.observatory_scan_job import ScanAlreadyActive
from app.services.sandbox_common import kind_of

ROOT_NAME = "Library"
SEARCH_CAP = 200
KINDS = ("video", "image", "audio")


class CatalogueError(Exception):
    """A refusal with a plain-English message; `status` is the HTTP status it maps to and
    `code` (when set) lets a client tell two refusals with one status apart."""

    status = 400
    code: str | None = None


class NoRoot(CatalogueError):
    status = 400


class FolderNotFound(CatalogueError):
    status = 404


class FileNotFound(CatalogueError):
    status = 404


class InvalidCover(CatalogueError):
    status = 400


class RootChangeNeedsConfirm(CatalogueError):
    status = 409
    code = "needs_confirm"


# --- helpers ------------------------------------------------------------------------------


def _under(column, rel: str):
    """`column` is `rel` or a path beneath it. A range, not LIKE: it is case-sensitive and
    uses the index ("rel0" is the first string after every "rel/...")."""
    if rel == "":
        return true()
    return or_(column == rel, and_(column >= rel + "/", column < rel + "0"))


def _natural_key(name: str) -> list:
    """Case-insensitive with digit runs compared as numbers: img2 before img10."""
    parts = re.split(r"(\d+)", name.casefold())
    return [int(p) if i % 2 else p for i, p in enumerate(parts)]


def _entry(e: ObsEntry, favorite: bool) -> dict:
    return {
        "rel_path": e.rel_path,
        "name": e.name,
        "kind": e.kind,
        "size": e.size,
        "mtime": e.mtime,
        "width": e.width,
        "height": e.height,
        "duration": e.duration,
        "orientation": e.orientation,
        "taken_at": e.taken_at,
        "missing": e.missing,
        "favorite": favorite,
    }


def _stub_entry(rel_path: str) -> dict:
    """A favorite whose file the catalogue has no row for (never scanned, or rebuilt)."""
    name = rel_path.rpartition("/")[2]
    kind = kind_of(name)
    return {
        "rel_path": rel_path,
        "name": name,
        "kind": kind if kind in KINDS else "image",
        "size": 0,
        "mtime": 0.0,
        "width": None,
        "height": None,
        "duration": None,
        "orientation": None,
        "taken_at": None,
        "missing": True,
        "favorite": True,
    }


@dataclass
class _Tree:
    """Direct-child counts for every folder in the subtree under `root_rel`, from one query."""

    root_rel: str
    direct: dict[str, dict[str, int]] = field(default_factory=dict)
    children: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))

    @property
    def known(self) -> bool:
        return self.root_rel == "" or bool(self.direct)


def _tree(db: Session, rel: str) -> _Tree:
    tree = _Tree(rel)
    rows = db.execute(
        select(ObsEntry.folder, ObsEntry.kind, func.count())
        .where(_under(ObsEntry.folder, rel))
        .group_by(ObsEntry.folder, ObsEntry.kind)
    ).all()
    for folder, kind, n in rows:
        tree.direct.setdefault(folder, {})[kind] = n
        cur = folder
        while cur != rel:
            parent = cur.rpartition("/")[0]
            tree.children[parent].add(cur)
            cur = parent
    return tree


def _user_maps(db: Session, rel: str):
    aliases = {
        a.folder: a.name
        for a in db.scalars(select(ObsFolderAlias).where(_under(ObsFolderAlias.folder, rel)))
    }
    covers = {
        c.folder: c
        for c in db.scalars(select(ObsFolderCover).where(_under(ObsFolderCover.folder, rel)))
    }
    return aliases, covers


def _folder(tree: _Tree, aliases: dict, covers: dict, rel: str) -> dict:
    counts = tree.direct.get(rel, {})
    cover = covers.get(rel)
    return {
        "rel_path": rel,
        "name": ROOT_NAME if rel == "" else rel.rpartition("/")[2],
        "alias": None if rel == "" else aliases.get(rel),
        "cover": cover.cover_rel_path if cover else None,
        "color": cover.color if cover else None,
        "counts": {
            "video": counts.get("video", 0),
            "image": counts.get("image", 0),
            "audio": counts.get("audio", 0),
            "folders": len(tree.children.get(rel, ())),
        },
    }


def _display(folder: dict) -> str:
    return folder["alias"] or folder["name"]


# --- folder view --------------------------------------------------------------------------


def folder_known(db: Session, rel: str) -> bool:
    return (
        rel == ""
        or db.scalar(select(ObsEntry.rel_path).where(_under(ObsEntry.folder, rel)).limit(1))
        is not None
    )


def folder_view(db: Session, rel: str, kind: str | None, sort: str) -> dict:
    tree = _tree(db, rel)
    if not tree.known:
        raise FolderNotFound("Folder not found")
    aliases, covers = _user_maps(db, rel)

    subfolders = [_folder(tree, aliases, covers, c) for c in tree.children.get(rel, ())]
    subfolders.sort(key=lambda f: (_natural_key(_display(f)), f["rel_path"]))

    stmt = (
        select(ObsEntry, ObsFavorite.rel_path)
        .outerjoin(ObsFavorite, ObsFavorite.rel_path == ObsEntry.rel_path)
        .where(ObsEntry.folder == rel)
    )
    if kind is not None:
        stmt = stmt.where(ObsEntry.kind == kind)
    entries = [_entry(e, fav is not None) for e, fav in db.execute(stmt).all()]
    entries.sort(key=lambda e: _natural_key(e["name"]))  # the tiebreak for every key
    if sort == "size":
        entries.sort(key=lambda e: -e["size"])
    elif sort == "date":
        entries.sort(key=lambda e: -(e["taken_at"] if e["taken_at"] is not None else e["mtime"]))

    parts = rel.split("/") if rel else []
    trail = ["/".join(parts[:i]) for i in range(1, len(parts) + 1)]
    named = {
        a.folder: a.name
        for a in db.scalars(select(ObsFolderAlias).where(ObsFolderAlias.folder.in_(trail)))
    }
    crumbs = [{"rel_path": "", "name": ROOT_NAME}] + [
        {"rel_path": p, "name": named.get(p) or part} for p, part in zip(trail, parts, strict=True)
    ]

    return {
        "folder": _folder(tree, aliases, covers, rel),
        "breadcrumbs": crumbs,
        "subfolders": subfolders,
        "entries": entries,
    }


def folder_object(db: Session, rel: str) -> dict:
    """One folder's `ObsFolder` (404 when unknown)."""
    tree = _tree(db, rel)
    if not tree.known:
        raise FolderNotFound("Folder not found")
    aliases, covers = _user_maps(db, rel)
    return _folder(tree, aliases, covers, rel)


# --- search -------------------------------------------------------------------------------


def _like_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _rank(needle: str, hay: str) -> int | None:
    """0 prefix, 1 word start, 2 substring, None no match (both already `name_key`s)."""
    if hay.startswith(needle):
        return 0
    if re.search(r"[ _\-.(\[]" + re.escape(needle), hay):
        return 1
    return 2 if needle in hay else None


def search(db: Session, q: str) -> dict:
    result: dict = {"folders": [], "video": [], "image": [], "audio": []}
    needle = name_key(q).strip()
    if not needle:
        return result
    esc = _like_escape(needle)

    def like(pattern: str):
        return ObsEntry.name_key.like(pattern, escape="\\")

    word = or_(*[like(f"%{_like_escape(sep)}{esc}%") for sep in (" ", "_", "-", ".", "(", "[")])
    rank = case((like(f"{esc}%"), 0), (word, 1), else_=2)
    for kind in KINDS:
        stmt = (
            select(ObsEntry, ObsFavorite.rel_path)
            .outerjoin(ObsFavorite, ObsFavorite.rel_path == ObsEntry.rel_path)
            .where(ObsEntry.kind == kind, like(f"%{esc}%"))
            .order_by(rank, ObsEntry.name_key, ObsEntry.rel_path)
            .limit(SEARCH_CAP)
        )
        result[kind] = [_entry(e, fav is not None) for e, fav in db.execute(stmt).all()]

    tree = _tree(db, "")
    aliases, covers = _user_maps(db, "")
    ranked = []
    for path in {p for kids in tree.children.values() for p in kids}:
        name = path.rpartition("/")[2]
        ranks = [
            r
            for r in (_rank(needle, name_key(name)), _rank(needle, name_key(aliases.get(path, ""))))
            if r is not None
        ]
        if ranks:
            ranked.append((min(ranks), name_key(aliases.get(path) or name), path))
    ranked.sort()
    result["folders"] = [_folder(tree, aliases, covers, p) for _, _, p in ranked[:SEARCH_CAP]]
    return result


# --- favorites ----------------------------------------------------------------------------


def favorites(db: Session, kind: str | None) -> list[dict]:
    return [
        _entry(row.entry, True) if row.entry is not None else _stub_entry(row.rel_path)
        for row in ud.list_favorites(db, kind)
    ]


def favorite_folders(db: Session, kind: str | None) -> list[dict]:
    """The folders that hold favorites, as `ObsFolder`s, so the UI needs one request."""
    seen: dict[str, None] = {}
    for row in ud.list_favorites(db, kind):
        seen.setdefault(row.rel_path.rpartition("/")[0])
    tree = _tree(db, "")  # one pass over the catalogue, however many folders there are
    aliases, covers = _user_maps(db, "")
    return [_folder(tree, aliases, covers, rel) for rel in seen]


def set_favorite(db: Session, path: str, on: bool) -> str:
    rel = ud.normalize_rel(path)
    if not rel:
        raise ud.InvalidRelPath("No file chosen")
    if on and db.get(ObsEntry, rel) is None:
        raise FileNotFound("File not found")
    ud.set_favorite(db, rel, on)
    return rel


# --- aliases and covers -------------------------------------------------------------------


def set_alias(db: Session, folder: str, name: str | None) -> dict:
    rel = ud.normalize_rel(folder)
    if not folder_known(db, rel):
        raise FolderNotFound("Folder not found")
    ud.set_alias(db, rel, name.strip() if name is not None else None)
    return folder_object(db, rel)


def cover_color(db: Session, entry: ObsEntry) -> str | None:
    """Hook for the folder colour taken from the cover (filled in with the colour work)."""
    return None


def set_cover(db: Session, folder: str, path: str | None) -> dict:
    rel = ud.normalize_rel(folder)
    cover = None if path is None else ud.normalize_rel(path)
    if not folder_known(db, rel):
        raise FolderNotFound("Folder not found")
    color = None
    if cover is not None:
        entry = db.get(ObsEntry, cover)
        if entry is None:
            raise FileNotFound("File not found")
        beneath = rel == "" or entry.folder == rel or entry.folder.startswith(rel + "/")
        if entry.kind not in ("image", "video") or entry.missing or not beneath:
            raise InvalidCover("A cover must be a photo or video that is in this folder")
        color = cover_color(db, entry)
    ud.set_cover(db, rel, cover, color)
    return folder_object(db, rel)


# --- the root -----------------------------------------------------------------------------


def has_user_data(db: Session) -> bool:
    return any(
        db.scalar(select(model).limit(1)) is not None
        for model in (ObsFavorite, ObsFolderAlias, ObsFolderCover)
    )


def root_state(db: Session, scan_active: bool) -> dict:
    return {
        "root": get_meta(db, "root"),
        "last_scan_at": get_meta(db, "last_scan_at"),
        "last_scan_status": get_meta(db, "last_scan_status"),
        "scan_active": scan_active,
    }


def change_root(db: Session, new_root: str, confirm: bool, scan_active: bool) -> bool:
    """Adopt `new_root` (already validated). True when a scan should now be started.

    The same root is a no-op. A different one rebuilds the file list but never touches your
    favorites, names or covers (keyed by relative path, they show as missing where the new
    folder lacks the file); because that is a big change, it needs `confirm` once any exist.
    """
    stored = get_meta(db, "root")
    if stored == new_root:
        return False
    if scan_active:
        raise ScanAlreadyActive("A scan is already running")
    if stored is not None and has_user_data(db) and not confirm:
        raise RootChangeNeedsConfirm(
            "Changing the folder rebuilds the file list. Your favorites, names and covers are "
            "kept, and anything missing from the new folder shows as missing. Confirm to continue."
        )
    reset_catalogue(db, new_root)
    return True
