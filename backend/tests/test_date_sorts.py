"""The files and images lists sort by each of the three dates: content date, when the scanner
first saw the file (`created_at`) and the file's own mtime. Rows are generated here."""

from datetime import datetime

from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.library import Library


def _videos(lib_env):
    s = lib_env.Session()
    try:
        lib = Library(name="v", path=str(lib_env.root / "v"))
        s.add(lib)
        s.commit()
        for name, content, modified, seen in [
            ("a.mp4", 300.0, 100.0, datetime(2026, 1, 3)),
            ("b.mp4", 100.0, 300.0, datetime(2026, 1, 1)),
            ("c.mp4", 200.0, 200.0, datetime(2026, 1, 2)),
            ("d.mp4", None, None, datetime(2026, 1, 4)),
        ]:
            s.add(
                File(
                    library_id=lib.id,
                    path=f"/v/{name}",
                    filename=name,
                    extension="mp4",
                    size=1,
                    file_date=content,
                    file_mtime=modified,
                    created_at=seen,
                )
            )
        s.commit()
        return lib.id
    finally:
        s.close()


def _names(client, path, **params):
    r = client.get(path, params={"page_size": 100, **params})
    assert r.status_code == 200
    return [f["filename"] for f in r.json()["items"]]


def test_files_sort_by_each_date(lib_env):
    lib_id = _videos(lib_env)

    def by(key, direction):
        return _names(
            lib_env.client,
            "/api/files",
            library_id=lib_id,
            sort_by=key,
            sort_dir=direction,
        )

    # A file with no value for a date sorts last either way.
    assert by("file_date", "asc") == ["b.mp4", "c.mp4", "a.mp4", "d.mp4"]
    assert by("file_date", "desc") == ["a.mp4", "c.mp4", "b.mp4", "d.mp4"]
    assert by("file_mtime", "asc") == ["a.mp4", "c.mp4", "b.mp4", "d.mp4"]
    assert by("file_mtime", "desc") == ["b.mp4", "c.mp4", "a.mp4", "d.mp4"]
    assert by("created_at", "asc") == ["b.mp4", "c.mp4", "a.mp4", "d.mp4"]
    assert by("created_at", "desc") == ["d.mp4", "a.mp4", "c.mp4", "b.mp4"]


def test_images_sort_by_each_date(lib_env):
    s = lib_env.Session()
    try:
        lib = ImageLibrary(name="i", path=str(lib_env.root / "i"))
        s.add(lib)
        s.commit()
        for name, content, modified, seen in [
            ("a.jpg", 300.0, 100.0, datetime(2026, 1, 3)),
            ("b.jpg", 100.0, 300.0, datetime(2026, 1, 1)),
            ("c.jpg", None, 150.0, datetime(2026, 1, 2)),  # no embedded date: its mtime
            ("d.jpg", None, None, datetime(2026, 1, 4)),  # no date at all
        ]:
            s.add(
                ImageFile(
                    library_id=lib.id,
                    path=f"/i/{name}",
                    filename=name,
                    extension="jpg",
                    size=1,
                    exif_date=content,
                    file_mtime=modified,
                    created_at=seen,
                )
            )
        s.commit()
        lib_id = lib.id
    finally:
        s.close()

    def by(key, direction="asc"):
        return _names(
            lib_env.client, "/api/images", library_id=lib_id, sort_by=key, sort_dir=direction
        )

    # A photo with no embedded date is placed by its mtime; one with neither goes last.
    assert by("date") == ["b.jpg", "c.jpg", "a.jpg", "d.jpg"]
    assert by("file_mtime") == ["a.jpg", "c.jpg", "b.jpg", "d.jpg"]
    assert by("created_at") == ["b.jpg", "c.jpg", "a.jpg", "d.jpg"]
    assert by("created_at", "desc") == ["d.jpg", "a.jpg", "c.jpg", "b.jpg"]
