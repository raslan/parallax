"""Observatory's read side: folder views, search, favorites and the user-data writes that need
the catalogue (a cover must be a real file in the folder). Pure database work, no filesystem.

Everything is keyed by the relative paths of `observatory_user_data.normalize_rel`. A folder is
"known" when any entry (missing or not) sits in it or beneath it, or it is the root. Counts
include missing entries, since they are still listed (dimmed).

Search matches `observatory_keys.name_key` (case- and accent-insensitive) of both the query and
the name, files by `LIKE` on the stored `obs_entry.name_key`, folders by alias or folder name.
"""

import os
import re
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session

from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderCover,
    ObsRoot,
)
from app.services import observatory_cover as cover_svc
from app.services import observatory_live as live
from app.services import observatory_user_data as ud
from app.services.observatory_keys import name_key, under
from app.services.observatory_roots import (
    NO_ROOT,
    CatalogueError,
    add_root,
    check_free,
    find_root,
    reset_catalogue,
)
from app.services.observatory_scan_job import ScanAlreadyActive
from app.services.sandbox_common import kind_of

ROOT_NAME = "Library"
SEARCH_CAP = 200
KINDS = ("video", "image", "audio")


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


def _natural_key(name: str) -> list:
    """Case-insensitive with digit runs compared as numbers: img2 before img10."""
    parts = re.split(r"(\d+)", name.casefold())
    return [int(p) if i % 2 else p for i, p in enumerate(parts)]


def _listed():
    """A Live Photo's clip is shown through its photo, so listings leave it out."""
    return ObsEntry.live_of.is_(None)


def _entry(e: ObsEntry, favorite: bool) -> dict:
    return {
        "live_clip": e.live_clip if e.kind == "image" else None,
        # False only for a photo whose pairing has not run (or is stale): ask `live-clips`.
        "live_checked": e.kind != "image" or e.live_sig == live.signature(e.size, e.mtime),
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
        "added_at": e.added_at,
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
        "live_clip": None,
        "live_checked": True,
    }


@dataclass
class _Tree:
    """Direct-child counts for every folder in the subtree under `root_rel`, from one query."""

    root_rel: str
    direct: dict[str, dict[str, int]] = field(default_factory=dict)
    # Everything inside each folder, at any depth: file counts per kind, total size and duration,
    # the newest content date, added time and modified time. What a folder sorts by.
    deep: dict[str, dict[str, float]] = field(default_factory=dict)
    children: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))

    @property
    def known(self) -> bool:
        return self.root_rel == "" or bool(self.direct)


def _tree(db: Session, root_id: int, rel: str) -> _Tree:
    tree = _Tree(rel)
    rows = db.execute(
        select(
            ObsEntry.folder,
            ObsEntry.kind,
            func.count(),
            func.sum(ObsEntry.size),
            func.sum(ObsEntry.duration),
            func.max(func.coalesce(ObsEntry.taken_at, ObsEntry.mtime)),
            func.max(func.coalesce(ObsEntry.added_at, ObsEntry.mtime)),
            func.max(ObsEntry.mtime),
        )
        .where(ObsEntry.root_id == root_id, under(ObsEntry.folder, rel), _listed())
        .group_by(ObsEntry.folder, ObsEntry.kind)
    ).all()
    for folder, kind, n, size, duration, date, added, modified in rows:
        tree.direct.setdefault(folder, {})[kind] = n
        cur = folder
        while True:
            d = tree.deep.setdefault(
                cur,
                {"video": 0, "image": 0, "audio": 0, "size": 0, "timed_size": 0, "duration": 0},
            )
            d[kind] = d.get(kind, 0) + n
            d["size"] += size or 0
            if kind != "image":  # bytes of what has a length, so bitrate never counts photos
                d["timed_size"] += size or 0
            d["duration"] += duration or 0
            d["date"] = max(d.get("date", date), date)
            d["added"] = max(d.get("added", added), added)
            d["modified"] = max(d.get("modified", modified), modified)
            if cur == rel:
                break
            parent = cur.rpartition("/")[0]
            tree.children[parent].add(cur)
            cur = parent
    return tree


def _user_maps(db: Session, root_id: int, rel: str):
    aliases = {
        a.folder: a.name
        for a in db.scalars(
            select(ObsFolderAlias).where(
                ObsFolderAlias.root_id == root_id, under(ObsFolderAlias.folder, rel)
            )
        )
    }
    covers = {
        c.folder: c
        for c in db.scalars(
            select(ObsFolderCover).where(
                ObsFolderCover.root_id == root_id, under(ObsFolderCover.folder, rel)
            )
        )
    }
    return aliases, covers


def _folder(tree: _Tree, aliases: dict, covers: dict, autos: dict, rel: str) -> dict:
    """The `ObsFolder`: the one cover to show and the colour of that same picture. The user's
    pick when they made one, else the automatic cover (the newest photo or video anywhere inside)
    with its cached colour, which is null until `observatory_cover` has filled it."""
    counts = tree.direct.get(rel, {})
    picked = covers.get(rel)
    auto = autos.get(rel)
    chosen = picked is not None and picked.cover_rel_path is not None
    if picked is not None and chosen:
        cover, color = picked.cover_rel_path, picked.color
    else:
        cover = auto.rel if auto else None
        color = auto.color if auto else None
    return {
        "rel_path": rel,
        "name": ROOT_NAME if rel == "" else rel.rpartition("/")[2],
        "alias": None if rel == "" else aliases.get(rel),
        "cover": cover,
        "cover_picked": chosen,
        "color": color,
        "counts": {
            "video": counts.get("video", 0),
            "image": counts.get("image", 0),
            "audio": counts.get("audio", 0),
            "folders": len(tree.children.get(rel, ())),
        },
        "inside": {k: int(tree.deep.get(rel, {}).get(k, 0)) for k in ("video", "image", "audio")},
    }


def _display(folder: dict) -> str:
    return folder["alias"] or folder["name"]


# --- folder view --------------------------------------------------------------------------


def _favorite_join():
    return and_(ObsFavorite.root_id == ObsEntry.root_id, ObsFavorite.rel_path == ObsEntry.rel_path)


def file_counts(db: Session) -> dict[int, int]:
    """Listed files (not missing, not a Live clip) per library, in one grouped query."""
    rows = db.execute(
        select(ObsEntry.root_id, func.count())
        .where(ObsEntry.missing.is_(False), _listed())
        .group_by(ObsEntry.root_id)
    )
    return {root_id: n for root_id, n in rows}


def kept_counts(db: Session) -> tuple[dict[int, int], dict[int, int]]:
    """Favorites and folder names per library (what a removal could keep), one query each."""
    favorites = dict(
        db.execute(select(ObsFavorite.root_id, func.count()).group_by(ObsFavorite.root_id)).all()
    )
    names = dict(
        db.execute(
            select(ObsFolderAlias.root_id, func.count()).group_by(ObsFolderAlias.root_id)
        ).all()
    )
    return favorites, names


def folder_known(db: Session, root_id: int, rel: str) -> bool:
    return (
        rel == ""
        or db.scalar(
            select(ObsEntry.rel_path)
            .where(ObsEntry.root_id == root_id, under(ObsEntry.folder, rel))
            .limit(1)
        )
        is not None
    )


# Sort keys that start with the first name; every other key starts with the largest, newest or
# longest (the direction the screen's own first click expects).
_ASCENDING_FIRST = {"name", "extension"}


def _is_descending(sort: str, descending: bool | None) -> bool:
    return sort not in _ASCENDING_FIRST if descending is None else descending


def _sort_value(e: ObsEntry, sort: str) -> float | str | None:
    """What a file sorts by; None when it has none (no length, no bitrate): those stay last."""
    if sort == "extension":
        return os.path.splitext(e.name)[1].lower()
    if sort == "size":
        return e.size
    if sort == "duration":
        return e.duration
    if sort == "bitrate":  # bits per second over the whole file, as ffprobe reports a container
        return e.size * 8 / e.duration if e.duration else None
    if sort == "added":
        return e.added_at if e.added_at is not None else e.mtime
    if sort == "modified":
        return e.mtime
    return e.taken_at if e.taken_at is not None else e.mtime  # "date"


def _folder_sort_value(deep: dict[str, float] | None, sort: str) -> float | None:
    """What a folder sorts by: the same key as its files, over everything inside it."""
    if not deep:
        return None
    if sort == "size":
        return deep["size"] or None
    if sort == "duration":
        return deep["duration"] or None
    if sort == "bitrate":
        return deep["timed_size"] * 8 / deep["duration"] if deep["duration"] else None
    if sort == "added":
        return deep.get("added")
    if sort == "modified":
        return deep.get("modified")
    return deep.get("date")  # "date"


def _sorted_entries(rows: list, sort: str, descending: bool | None) -> list:
    """`rows` are (ObsEntry, favorite) pairs. The natural name is the tiebreak for every key, and
    a file with no value for the key stays last in either direction."""
    desc = _is_descending(sort, descending)
    rows = sorted(rows, key=lambda r: _natural_key(r[0].name))
    if sort == "name":
        return rows[::-1] if desc else rows
    valued = [(v, r) for r in rows if (v := _sort_value(r[0], sort)) is not None]
    missing = [r for r in rows if _sort_value(r[0], sort) is None]
    valued.sort(key=lambda t: t[0], reverse=desc)  # stable: equal values keep the name order
    return [r for _, r in valued] + missing


def folder_view(
    db: Session,
    root_id: int,
    rel: str,
    kind: str | None,
    sort: str,
    descending: bool | None = None,
) -> dict:
    tree = _tree(db, root_id, rel)
    if not tree.known:
        raise FolderNotFound("Folder not found")
    aliases, covers = _user_maps(db, root_id, rel)
    children = list(tree.children.get(rel, ()))
    autos = cover_svc.auto_covers(db, root_id, [rel, *children])

    subfolders = [_folder(tree, aliases, covers, autos, c) for c in children]
    # A folder has a name and nothing else to sort by: name and extension order it in the chosen
    # direction, every other key leaves it A to Z.
    desc = _is_descending(sort, descending)
    subfolders.sort(
        key=lambda f: (_natural_key(_display(f)), f["rel_path"]),
        reverse=sort in _ASCENDING_FIRST and desc,
    )
    if sort not in _ASCENDING_FIRST:
        # By what is inside (total size or length, newest picture, newest arrival); a folder
        # with no value stays last, A to Z, like a file with none.
        values = {
            f["rel_path"]: _folder_sort_value(tree.deep.get(f["rel_path"]), sort)
            for f in subfolders
        }
        valued = sorted(
            (f for f in subfolders if values[f["rel_path"]] is not None),
            key=lambda f: values[f["rel_path"]],
            reverse=desc,
        )  # stable: equal values keep the name order
        subfolders = valued + [f for f in subfolders if values[f["rel_path"]] is None]

    stmt = (
        select(ObsEntry, ObsFavorite.rel_path)
        .outerjoin(ObsFavorite, _favorite_join())
        .where(ObsEntry.root_id == root_id, ObsEntry.folder == rel, _listed())
    )
    if kind is not None:
        stmt = stmt.where(ObsEntry.kind == kind)
    entries = [
        _entry(e, fav is not None)
        for e, fav in _sorted_entries(db.execute(stmt).all(), sort, descending)
    ]

    parts = rel.split("/") if rel else []
    trail = ["/".join(parts[:i]) for i in range(1, len(parts) + 1)]
    named = {
        a.folder: a.name
        for a in db.scalars(
            select(ObsFolderAlias).where(
                ObsFolderAlias.root_id == root_id, ObsFolderAlias.folder.in_(trail)
            )
        )
    }
    crumbs = [{"rel_path": "", "name": ROOT_NAME}] + [
        {"rel_path": p, "name": named.get(p) or part} for p, part in zip(trail, parts, strict=True)
    ]

    return {
        "folder": _fill_color(db, root_id, _folder(tree, aliases, covers, autos, rel), autos),
        "breadcrumbs": crumbs,
        "subfolders": subfolders,
        "entries": entries,
    }


def folder_object(db: Session, root_id: int, rel: str) -> dict:
    """One folder's `ObsFolder` (404 when unknown)."""
    tree = _tree(db, root_id, rel)
    if not tree.known:
        raise FolderNotFound("Folder not found")
    aliases, covers = _user_maps(db, root_id, rel)
    autos = cover_svc.auto_covers(db, root_id, [rel])
    return _fill_color(db, root_id, _folder(tree, aliases, covers, autos, rel), autos)


def _fill_color(db: Session, root_id: int, folder: dict, autos: dict) -> dict:
    """The one decode a request may make: an unpicked folder's own automatic colour, when not
    cached yet, is computed (session closed meanwhile) and cached."""
    auto = autos.get(folder["rel_path"])
    if auto is not None and not auto.cached and not folder["cover_picked"]:
        folder["color"] = cover_svc.fill(db, root_id, folder["rel_path"], auto)
    return folder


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


def search(db: Session, root_id: int, q: str) -> dict:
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
            .outerjoin(ObsFavorite, _favorite_join())
            .where(ObsEntry.root_id == root_id, ObsEntry.kind == kind, like(f"%{esc}%"), _listed())
            .order_by(rank, ObsEntry.name_key, ObsEntry.rel_path)
            .limit(SEARCH_CAP)
        )
        result[kind] = [_entry(e, fav is not None) for e, fav in db.execute(stmt).all()]

    tree = _tree(db, root_id, "")
    aliases, covers = _user_maps(db, root_id, "")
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
    shown = [p for _, _, p in ranked[:SEARCH_CAP]]
    autos = cover_svc.auto_covers(db, root_id, shown)
    result["folders"] = [_folder(tree, aliases, covers, autos, p) for p in shown]
    return result


# --- favorites ----------------------------------------------------------------------------


def _visible_favorites(db: Session, root_id: int, kind: str | None) -> list:
    """Favorites minus a paired Live Photo clip: the star stays stored, the clip is shown
    through its photo, and it is listed again once the pairing ends."""
    return [
        row
        for row in ud.list_favorites(db, root_id, kind)
        if row.entry is None or row.entry.live_of is None
    ]


def favorites(db: Session, root_id: int, kind: str | None) -> list[dict]:
    return [
        _entry(row.entry, True) if row.entry is not None else _stub_entry(row.rel_path)
        for row in _visible_favorites(db, root_id, kind)
    ]


def favorite_folders(db: Session, root_id: int, kind: str | None) -> list[dict]:
    """The folders that hold favorites, as `ObsFolder`s, so the UI needs one request."""
    seen: dict[str, None] = {}
    for row in _visible_favorites(db, root_id, kind):
        seen.setdefault(row.rel_path.rpartition("/")[0])
    tree = _tree(db, root_id, "")  # one pass over the catalogue, however many folders there are
    aliases, covers = _user_maps(db, root_id, "")
    autos = cover_svc.auto_covers(db, root_id, list(seen))
    return [_folder(tree, aliases, covers, autos, rel) for rel in seen]


def set_favorite(db: Session, root_id: int, path: str, on: bool) -> str:
    _need_root(root_id)
    rel = ud.normalize_rel(path)
    if not rel:
        raise ud.InvalidRelPath("No file chosen")
    if on and db.get(ObsEntry, (root_id, rel)) is None:
        raise FileNotFound("File not found")
    ud.set_favorite(db, root_id, rel, on)
    return rel


# --- aliases and covers -------------------------------------------------------------------


def _need_root(root_id: int) -> None:
    """A write needs a real root: `NO_ROOT` means none exists yet and nothing may be stored."""
    if root_id == NO_ROOT:
        raise NoRoot("No folder chosen yet")


def set_alias(db: Session, root_id: int, folder: str, name: str | None) -> dict:
    _need_root(root_id)
    rel = ud.normalize_rel(folder)
    if not folder_known(db, root_id, rel):
        raise FolderNotFound("Folder not found")
    ud.set_alias(db, root_id, rel, name.strip() if name is not None else None)
    return folder_object(db, root_id, rel)


def set_cover(db: Session, root_id: int, folder: str, path: str | None) -> dict:
    _need_root(root_id)
    rel = ud.normalize_rel(folder)
    cover = None if path is None else ud.normalize_rel(path)
    if not folder_known(db, root_id, rel):
        raise FolderNotFound("Folder not found")
    color = None
    if cover is not None:
        entry = db.get(ObsEntry, (root_id, cover))
        if entry is None:
            raise FileNotFound("File not found")
        beneath = rel == "" or entry.folder == rel or entry.folder.startswith(rel + "/")
        if entry.kind not in ("image", "video") or entry.missing or not beneath:
            raise InvalidCover("A cover must be a photo or video that is in this folder")
        # Decoded with no session open (`entry_color` closes it); a null colour is stored as is.
        color = cover_svc.entry_color(db, root_id, cover)
    ud.set_cover(db, root_id, rel, cover, color)
    return folder_object(db, root_id, rel)


# --- the roots ----------------------------------------------------------------------------


def has_user_data(db: Session, root_id: int) -> bool:
    return any(
        db.scalar(select(model).where(model.root_id == root_id).limit(1)) is not None
        for model in (ObsFavorite, ObsFolderAlias, ObsFolderCover)
    )


def root_state(db: Session, root: ObsRoot | None, scan_active: bool) -> dict:
    """The default-root shape `GET|PUT /root` answers with (all null before a folder is chosen)."""
    return {
        "root": root.path if root is not None else None,
        "last_scan_at": root.last_scan_at if root is not None else None,
        "last_scan_status": root.last_scan_status if root is not None else None,
        "scan_active": scan_active,
    }


def change_root(
    db: Session, new_root: str, confirm: bool, scan_active: Callable[[int], bool]
) -> ObsRoot | None:
    """Make `new_root` (already validated) the default (first) root's folder; the root to scan
    now, or None when nothing changed. `scan_active(root_id)` says whether that root is scanning.

    No root yet: one is added. The same folder is a no-op. A different one rebuilds that root's
    file list but never touches your favorites, names or covers (keyed by relative path, they
    show as missing where the new folder lacks the file); because that is a big change, it needs
    `confirm` once any exist for the root.
    """
    root = find_root(db, None)
    if root is None:
        return add_root(db, new_root)
    real = os.path.realpath(new_root)
    if root.path == real:
        return None
    check_free(db, real, ignore_id=root.id)  # an overlap is answered before a confirmation
    if scan_active(root.id):
        raise ScanAlreadyActive("A scan is already running")
    if has_user_data(db, root.id) and not confirm:
        raise RootChangeNeedsConfirm(
            "Changing the folder rebuilds the file list. Your favorites, names and covers are "
            "kept, and anything missing from the new folder shows as missing. Confirm to continue."
        )
    reset_catalogue(db, root.id, new_root)
    return root
