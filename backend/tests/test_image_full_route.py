"""GET /images/{id}/full: HEIC/HEIF come back as JPEG, AVIF and the rest as the file (RAS-161)."""

import io

import pytest
from PIL import Image

from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from tests.image_samples import make_avif, make_heic


@pytest.fixture
def full(lib_env, monkeypatch):
    monkeypatch.setattr("app.api.images.SessionLocal", lib_env.Session)

    def add(name: str) -> int:
        s = lib_env.Session()
        lib = ImageLibrary(name="Pics", path=str(lib_env.root))
        s.add(lib)
        s.commit()
        row = ImageFile(
            library_id=lib.id,
            path=str(lib_env.root / name),
            filename=name,
            extension=name.rsplit(".", 1)[-1].lower(),
            size=1,
        )
        s.add(row)
        s.commit()
        image_id = row.id
        s.close()
        return image_id

    def get(name: str):
        return lib_env.client.get(f"/api/images/{add(name)}/full")

    return get


def test_full_heic_is_served_as_jpeg(full, lib_env):
    make_heic(str(lib_env.root / "a.heic"), size=(40, 20))
    resp = full("a.heic")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/jpeg"
    assert resp.content.startswith(b"\xff\xd8")
    assert Image.open(io.BytesIO(resp.content)).size == (40, 20)


def test_full_uppercase_heic_extension_is_converted(full, lib_env):
    make_heic(str(lib_env.root / "IMG.HEIC"), size=(40, 20))
    resp = full("IMG.HEIC")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/jpeg"
    assert resp.content.startswith(b"\xff\xd8")


def test_full_avif_is_served_raw_with_avif_type(full, lib_env):
    path = lib_env.root / "a.avif"
    make_avif(str(path))
    resp = full("a.avif")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/avif"
    assert resp.content == path.read_bytes()


def test_full_jpeg_unchanged(full, lib_env):
    path = lib_env.root / "a.jpg"
    Image.new("RGB", (8, 8)).save(path, "JPEG")
    resp = full("a.jpg")
    assert resp.status_code == 200
    assert resp.content == path.read_bytes()


def test_full_corrupt_heic_is_422(full, lib_env):
    (lib_env.root / "bad.heic").write_bytes(b"\x00\x01not an image" * 50)
    assert full("bad.heic").status_code == 422


def test_full_missing_file_is_404(full):
    assert full("gone.heic").status_code == 404
