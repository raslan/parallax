"""Rows for Observatory tests: a shared library folder and the files the catalogue lists in it."""

import os

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder

_LIBRARY = {"video": Library, "image": ImageLibrary, "audio": AudioLibrary}


def add_folder(Session, path: str, name: str | None = None) -> int:
    """A library folder at `path` (no files yet); returns its id."""
    with Session() as db:
        folder = LibraryFolder(name=name or os.path.basename(path), path=path)
        db.add(folder)
        db.commit()
        return folder.id


def add_files(Session, folder_id: int, rows: list[tuple[str, str]], **extra) -> None:
    """Lists `(rel path, kind)` files of the folder in the catalogue, creating its libraries."""
    with Session() as db:
        folder = db.get(LibraryFolder, folder_id)
        libs: dict[str, int] = {}
        for kind, model in _LIBRARY.items():
            lib = db.query(model).filter(model.path == folder.path).first()
            if lib is None and any(k == kind for _, k in rows):
                lib = model(path=folder.path, name=folder.name)
                db.add(lib)
                db.flush()
            if lib is not None:
                libs[kind] = lib.id
        for rel, kind in rows:
            path = f"{folder.path}/{rel}"
            name = rel.rpartition("/")[2]
            ext = os.path.splitext(name)[1].lower()
            fields = dict(extra.get(rel, {}))
            if kind == "video":
                db.add(File(library_id=libs[kind], path=path, filename=name, **fields))
            elif kind == "image":
                db.add(
                    ImageFile(
                        library_id=libs[kind],
                        path=path,
                        filename=name,
                        extension=ext,
                        size=1,
                        **fields,
                    )
                )
            else:
                db.add(
                    AudioFile(
                        library_id=libs[kind],
                        path=path,
                        filename=name,
                        extension=ext,
                        size=1,
                        **fields,
                    )
                )
        db.commit()


class LibClient:
    """A test client that names the library for Observatory routes: `root` (1, 2, ...) is the
    nth folder added with `folders`, and a call that names none uses the first."""

    def __init__(self, client, env):
        self._client = client
        self.env = env
        self.folders: dict[int, int] = {}

    def __getattr__(self, name):
        return getattr(self._client, name)

    def _library(self, root):
        if root is None:
            root = 1
        return self.folders.get(root, 999999)

    def _fix(self, kwargs, url=""):
        if "library=" in url:
            return kwargs
        for key in ("params", "json"):
            body = kwargs.get(key)
            if isinstance(body, dict) and "library" not in body:
                body = dict(body)
                kwargs[key] = body
                body["library"] = self._library(body.pop("root", None))
        if "params" not in kwargs and "json" not in kwargs:
            kwargs["params"] = {"library": self._library(None)}
        return kwargs

    def get(self, url, **kw):
        return self._client.get(url, **self._fix(kw, url))

    def post(self, url, **kw):
        return self._client.post(url, **self._fix(kw, url))

    def put(self, url, **kw):
        return self._client.put(url, **self._fix(kw, url))

    def delete(self, url, **kw):
        return self._client.delete(url, **self._fix(kw, url))
