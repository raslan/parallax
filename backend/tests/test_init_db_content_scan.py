from datetime import datetime

import pytest

from app.database import SessionLocal, init_db
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary


@pytest.fixture
def db():
    init_db()
    with SessionLocal() as s:
        _wipe(s)
        yield s
        _wipe(s)


def _wipe(s):
    for model in (ImageFile, ImageLibrary):
        s.query(model).delete()
    s.commit()


def test_a_start_never_marks_an_indexed_image_as_content_scanned(db):
    lib = ImageLibrary(name="x", path="/x")
    db.add(lib)
    db.commit()
    row = ImageFile(
        library_id=lib.id,
        path="/x/a.jpg",
        filename="a.jpg",
        extension="jpg",
        size=1,
        status="scanned",
        scanned_at=datetime(2026, 1, 1),
        file_mtime=5.0,
    )
    db.add(row)
    db.commit()

    init_db()
    db.expire_all()

    assert db.get(ImageFile, row.id).content_scanned_at is None
