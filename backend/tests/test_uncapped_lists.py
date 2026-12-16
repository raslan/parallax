from app.models.file import File
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary

MANY = 10_001


def _images(lib_env, count, status=ImageStatus.SCANNED):
    with lib_env.Session() as s:
        lib = ImageLibrary(name="many", path=str(lib_env.root / "i"))
        s.add(lib)
        s.flush()
        rows = [
            ImageFile(
                library_id=lib.id,
                path=f"/i/{status}-{n:05}.jpg",
                filename=f"{n:05}.jpg",
                extension="jpg",
                size=1,
                status=status,
            )
            for n in range(count)
        ]
        s.add_all(rows)
        s.flush()
        s.add_all(
            ImageDetection(image_id=rows[-1].id, label=label, confidence=0.9)
            for label in ("FEET_EXPOSED", "BELLY_EXPOSED")
        )
        s.commit()
        return lib.id


def test_every_video_is_listed(lib_env, tmp_path):
    root = tmp_path / "v"
    root.mkdir()
    folder = lib_env.client.post(
        "/api/library-folders", json={"path": str(root), "kinds": ["video"]}
    ).json()
    lib_id = folder["libraries"][0]["id"]
    with lib_env.Session() as s:
        s.add_all(
            File(library_id=lib_id, path=f"{root}/{n:05}.mp4", filename=f"{n:05}.mp4", size=1)
            for n in range(MANY)
        )
        s.commit()

    rows = lib_env.client.get("/api/catalogue", params={"folder_id": folder["id"]}).json()

    assert len(rows) == MANY
