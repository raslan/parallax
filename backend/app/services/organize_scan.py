"""Cached counts trees for the folder-browsing pages.

Each ``TreeScan`` is one page's tree; the module functions are Organize's.
One background scan of the saved root builds a tree of per-folder counts
(never file lists). The finished tree is swapped in atomically, so readers
never see a half-built tree. Hidden entries and symlinks are skipped.

Races: ``invalidate()`` bumps a generation; a scan from an older generation stops
at its next folder and never touches the progress or the cached tree. A delete
while a scan runs marks it dirty, and a dirty scan walks again on completion
(status stays ``running``), so the result never counts deleted entries.
"""

import contextlib
import os
import threading
from collections.abc import Iterator
from dataclasses import asdict, dataclass, field, fields

from app.services.common import is_text_name
from app.services.sandbox_common import is_hidden, kind_of

_KIND_FIELD = {"image": "images", "video": "videos", "audio": "audio", "other": "other"}


@dataclass
class Counts:
    files: int = 0
    images: int = 0
    videos: int = 0
    audio: int = 0
    other: int = 0
    bytes: int = 0

    def add(self, other: "Counts", sign: int = 1) -> None:
        for f in fields(self):
            setattr(self, f.name, getattr(self, f.name) + sign * getattr(other, f.name))


@dataclass
class FolderNode:
    path: str
    name: str
    direct: Counts = field(default_factory=Counts)
    total: Counts = field(default_factory=Counts)
    children: dict[str, "FolderNode"] = field(default_factory=dict)


_MAX_PASSES = 3


class _Stale(Exception):
    """The scan's generation was superseded mid-walk."""


class TreeScan:
    """One root's cached tree and the background scan that builds it."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tree: FolderNode | None = None
        self._state: dict = {
            "status": "idle",
            "folders_scanned": 0,
            "root": None,
            "refreshing": False,
        }
        # Bumped by invalidate(): a scan carries the generation it started under and only
        # reports progress / swaps in its tree while that is still current; a superseded
        # walk stops at the next folder.
        self._generation = 0
        # Set by a delete while a scan runs: the walk may have counted the deleted entries,
        # so the finished tree is not trusted and the scan walks again (bounded).
        self._dirty = False
        # File operations between their first disk change and their count update: a walk that
        # ends inside one is not swapped in, or the update would subtract from it twice.
        self._changes: set[object] = set()
        self._settled = threading.Condition(self._lock)

    def state(self) -> dict:
        with self._lock:
            return dict(self._state)

    def get_node(self, path: str) -> FolderNode | None:
        with self._lock:
            chain = self._ancestors(path)
            return chain[-1] if chain else None

    def invalidate(self) -> None:
        with self._lock:
            self._generation += 1
            self._dirty = False
            self._tree = None
            self._state.update(status="idle", folders_scanned=0, root=None, refreshing=False)
            # An operation stuck on a dead mount must not hold up the next root's scan.
            self._changes.clear()
            self._settled.notify_all()

    @contextlib.contextmanager
    def changing(self) -> Iterator[None]:
        """Held around a file operation, from before it touches the disk until its counts
        are applied."""
        token = object()
        with self._lock:
            self._changes.add(token)
        try:
            yield
        finally:
            with self._lock:
                self._changes.discard(token)
                self._settled.notify_all()

    def start(self, root: str, force: bool = False) -> None:
        """Start a background scan. Without ``force`` a finished tree of the same root stays
        readable until the new one replaces it (state ``refreshing``). While a scan runs no
        second one starts: a refresh walks once more instead, since it may already have
        passed what changed."""
        with self._lock:
            state = self._state
            if state["status"] == "running":
                self._dirty = self._dirty or state["refreshing"]
                return
            keep = not force and self._tree is not None and self._tree.path == root
            gen = self._generation
            state.update(status="running", folders_scanned=0, root=root, refreshing=keep)
        threading.Thread(target=self._run, args=(root, gen), daemon=True).start()

    def _run(self, root: str, gen: int) -> None:
        """Walk until a pass finishes with no delete landing during it (at most
        ``_MAX_PASSES``; the last pass is then trusted). Status stays ``running``
        across passes."""
        for attempt in range(1, _MAX_PASSES + 1):
            with self._lock:
                self._settled.wait_for(lambda: not self._changes)
                if gen != self._generation:
                    return
                self._dirty = False
                self._state["folders_scanned"] = 0
            try:
                tree = self._build(root, gen)
            except _Stale:
                return
            except Exception:
                with self._lock:
                    if gen == self._generation:
                        self._state.update(status="error", refreshing=False)
                return
            with self._lock:
                if gen != self._generation:
                    return
                if (self._dirty or self._changes) and attempt < _MAX_PASSES:
                    continue
                self._dirty = False
                self._tree = tree
                self._state.update(status="done", refreshing=False)
                return

    def _build(self, path: str, gen: int) -> FolderNode:
        if gen != self._generation:
            raise _Stale
        node = FolderNode(path=path, name=os.path.basename(path) or path)
        subdirs: list[str] = []
        try:
            with os.scandir(path) as it:
                for entry in it:
                    if is_hidden(entry.name):
                        continue
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_dir(follow_symlinks=False):
                            subdirs.append(entry.name)
                        elif entry.is_file(follow_symlinks=False):
                            size = entry.stat(follow_symlinks=False).st_size
                            node.direct.files += 1
                            node.direct.bytes += size
                            attr = _KIND_FIELD[kind_of(entry.name)]
                            setattr(node.direct, attr, getattr(node.direct, attr) + 1)
                    except OSError:
                        continue
        except OSError:
            pass  # unreadable directory: counted as empty, scan carries on
        node.total.add(node.direct)
        for name in subdirs:
            child = self._build(os.path.join(path, name), gen)
            node.children[name] = child
            node.total.add(child.total)
        with self._lock:
            if gen != self._generation:
                raise _Stale
            self._state["folders_scanned"] += 1
        return node

    def _mark_dirty_locked(self) -> None:
        if self._state["status"] == "running":
            self._dirty = True

    def _ancestors(self, path: str) -> list[FolderNode] | None:
        """Nodes from the root down to ``path`` inclusive (caller holds the lock)."""
        node = self._tree
        if node is None:
            return None
        rel = os.path.relpath(path, node.path)
        chain = [node]
        if rel == ".":
            return chain
        if rel.startswith(".."):
            return None
        for part in rel.split(os.sep):
            node = node.children.get(part)
            if node is None:
                return None
            chain.append(node)
        return chain

    def snapshot(self, path: str) -> dict | None:
        """Detached copy of a node's own data and its children, taken under the lock."""
        with self._lock:
            chain = self._ancestors(path)
            if not chain:
                return None
            node = chain[-1]
            return {
                "path": node.path,
                "name": node.name,
                "direct": asdict(node.direct),
                "total": asdict(node.total),
                "children": [
                    {
                        "path": c.path,
                        "name": c.name,
                        "direct": asdict(c.direct),
                        "total": asdict(c.total),
                    }
                    for c in node.children.values()
                ],
            }

    def folder_paths(self) -> list[str] | None:
        """Every folder below the root, sorted; None when nothing is cached."""
        with self._lock:
            if self._tree is None:
                return None
            found: list[str] = []
            waiting = [self._tree]
            while waiting:
                children = [c for c in waiting.pop().children.values() if is_text_name(c.name)]
                found += [c.path for c in children]
                waiting += children
        return sorted(found)

    def folder_view(self, root: str, real: str) -> dict | None:
        """``snapshot(real)`` shaped for the folder page: breadcrumbs from ``root`` down,
        ``parent`` (None at the root) and subfolders sorted case-insensitively.
        ``real`` must already be sandboxed inside ``root``. None when not cached."""
        node = self.snapshot(real)
        if node is None:
            return None
        crumbs = [{"name": os.path.basename(root) or root, "path": root}]
        cur = root
        rel = os.path.relpath(real, root)
        if rel != ".":
            for part in rel.split(os.sep):
                cur = os.path.join(cur, part)
                crumbs.append({"name": part, "path": cur})
        return {
            "path": node["path"],
            "name": node["name"],
            "parent": os.path.dirname(real) if real != root else None,
            "breadcrumbs": crumbs,
            "direct": node["direct"],
            "total": node["total"],
            "subfolders": sorted(node["children"], key=lambda c: c["name"].casefold()),
        }


organize_tree = TreeScan()
scan_state = organize_tree.state
get_node = organize_tree.get_node
invalidate = organize_tree.invalidate
changing = organize_tree.changing
start_scan = organize_tree.start
snapshot = organize_tree.snapshot
folder_view = organize_tree.folder_view


def file_counts(name: str, size: int) -> Counts:
    c = Counts(files=1, bytes=size)
    setattr(c, _KIND_FIELD[kind_of(name)], 1)
    return c


def _subtract(target: Counts, counts: Counts) -> None:
    """Subtract, clamping at zero (the cache can lag the disk)."""
    for f in fields(target):
        setattr(target, f.name, max(0, getattr(target, f.name) - getattr(counts, f.name)))


def apply_deleted_files(folder: str, counts: Counts) -> None:
    """Subtract deleted files from ``folder``'s direct and every total up the chain."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        chain = organize_tree._ancestors(folder)
        if not chain:
            return
        _subtract(chain[-1].direct, counts)
        for n in chain:
            _subtract(n.total, counts)


def apply_moved_to_subfolder(folder: str, name: str, counts: Counts) -> None:
    """Files moved from ``folder`` into its direct child ``name`` (created if the cache
    lacks it): ``folder``'s direct counts shrink, the child's grow. Totals of ``folder``
    and its ancestors are unchanged — the files are still somewhere beneath them."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        chain = organize_tree._ancestors(folder)
        if not chain:
            return
        parent = chain[-1]
        _subtract(parent.direct, counts)
        child = parent.children.get(name)
        if child is None:
            child = FolderNode(path=os.path.join(parent.path, name), name=name)
            parent.children[name] = child
        child.direct.add(counts)
        child.total.add(counts)


def apply_moved_between(src: str, dest: str, counts: Counts) -> None:
    """Files moved from folder ``src`` into the existing folder ``dest`` (anywhere in the
    tree): ``src``'s direct counts shrink, ``dest``'s grow, and every total on the path
    below the two folders' common ancestor follows; the common ancestors' totals are
    unchanged."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        src_chain = organize_tree._ancestors(src)
        dest_chain = organize_tree._ancestors(dest)
        if not src_chain or not dest_chain:
            return
        common = 0
        while (
            common < min(len(src_chain), len(dest_chain))
            and src_chain[common] is dest_chain[common]
        ):
            common += 1
        _subtract(src_chain[-1].direct, counts)
        dest_chain[-1].direct.add(counts)
        for n in src_chain[common:]:
            _subtract(n.total, counts)
        for n in dest_chain[common:]:
            n.total.add(counts)


def apply_recounted_file(folder: str, old: Counts, new: Counts) -> None:
    """A file of ``folder`` changed kind (renamed to another extension): swap its counts
    in ``folder``'s direct and every total up the chain."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        chain = organize_tree._ancestors(folder)
        if not chain:
            return
        _subtract(chain[-1].direct, old)
        chain[-1].direct.add(new)
        for n in chain:
            _subtract(n.total, old)
            n.total.add(new)


def apply_renamed_folder(path: str, new_name: str) -> None:
    """A folder was renamed in place: rename its node and re-path its whole subtree."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        chain = organize_tree._ancestors(path)
        if not chain or len(chain) < 2:
            return
        node, parent = chain[-1], chain[-2]
        del parent.children[node.name]
        _repath(node, os.path.join(parent.path, new_name), new_name)
        parent.children[new_name] = node


def _repath(node: FolderNode, path: str, name: str) -> None:
    node.path, node.name = path, name
    for child in node.children.values():
        _repath(child, os.path.join(path, child.name), child.name)


def remove_folder(path: str) -> None:
    """Drop a folder (and its subtree) from the tree and from ancestors' totals."""
    with organize_tree._lock:
        organize_tree._mark_dirty_locked()
        chain = organize_tree._ancestors(path)
        if not chain or len(chain) < 2:
            return
        node = chain[-1]
        for n in chain[:-1]:
            _subtract(n.total, node.total)
        del chain[-2].children[node.name]
