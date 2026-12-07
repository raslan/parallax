"""The video and image lists are never paged or capped: every page that shows "all items" reads
them whole. A library above the old ceiling of 10,000 must come back complete, with each image's
detections. Rows are generated here."""

from sqlalchemy import event

from app.models.file import File
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.library import Library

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
        # The last one, which the old ceiling cut off, has two detections.
        s.add_all(
            ImageDetection(image_id=rows[-1].id, label=label, confidence=0.9)
            for label in ("FEET_EXPOSED", "BELLY_EXPOSED")
        )
        s.commit()
        return lib.id


def test_every_video_is_listed(lib_env):
    with lib_env.Session() as s:
        lib = Library(name="many", path=str(lib_env.root / "v"))
        s.add(lib)
        s.flush()
        s.add_all(
            File(library_id=lib.id, path=f"/v/{n:05}.mp4", filename=f"{n:05}.mp4", size=1)
            for n in range(MANY)
        )
        s.commit()

    names = [f["filename"] for f in lib_env.client.get("/api/files").json()]
    assert len(names) == MANY
    assert names[-1] == f"{MANY - 1:05}.mp4"


def test_every_image_is_listed_with_its_detections(lib_env, engine):
    lib_id = _images(lib_env, MANY)
    detection_reads = []

    def count(conn, cursor, statement, *args):
        if "FROM image_detections" in statement and statement.startswith("SELECT image_det"):
            detection_reads.append(statement)

    event.listen(engine, "before_cursor_execute", count)
    try:
        for path, params in [
            ("/api/images", {}),
            ("/api/images", {"library_id": lib_id}),
            ("/api/images/detections", {"labels": "FEET_EXPOSED", "exclude": True}),
        ]:
            r = lib_env.client.get(path, params=params)
            assert r.status_code == 200
            items = r.json()
            if "labels" in params:
                assert len(items) == MANY - 1
                assert all(i["detections"] == [] for i in items)
            else:
                assert len(items) == MANY
                assert [d["label"] for d in items[-1]["detections"]] == [
                    "FEET_EXPOSED",
                    "BELLY_EXPOSED",
                ]
                assert items[0]["detections"] == []
    finally:
        event.remove(engine, "before_cursor_execute", count)
    # One read of the detections per request, not one per image.
    assert len(detection_reads) == 3


def test_every_quarantined_image_is_listed(lib_env):
    _images(lib_env, MANY, status=ImageStatus.QUARANTINED)
    items = lib_env.client.get("/api/images/quarantined").json()
    assert len(items) == MANY
    assert len(items[-1]["detections"]) == 2
