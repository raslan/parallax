import json
import re
import unicodedata

import pytest
from sqlalchemy import String, Text
from sqlalchemy.exc import IntegrityError

from app.database import Base
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageDetection, ImageFile
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibAlias, ObsLibCover
from app.models.original import Backup
from app.models.settings import Setting, get_setting
from app.models.show import Show, ShowVideo
from app.services import originals, thumbs
from app.services.folder_paths import EXEMPT, HANDLED, PathMap, repath_main
from app.services.observatory_repath import repath_observatory


def test_apply_matches_whole_segments():
    m = PathMap(dirs={"/m/a/b": "/m/a/z"})
    assert m.apply("/m/a/b/x.mp4") == "/m/a/z/x.mp4"
    assert m.apply("/m/a/b") == "/m/a/z"
    assert m.apply("/m/a/bc/x.mp4") is None


def test_apply_matches_nfd_and_keeps_the_tail():
    nfd = unicodedata.normalize("NFD", "é.jpg")
    m = PathMap(dirs={"/m/Café": "/m/Bar"})
    assert m.apply(f"/m/{unicodedata.normalize('NFD', 'Café')}/{nfd}") == f"/m/Bar/{nfd}"


def test_exact_file_wins_over_its_folder():
    m = PathMap(dirs={"/m/a": "/m/b"}, files={"/m/a/x.jpg": "/m/b/x (1).jpg"})
    assert m.apply("/m/a/x.jpg") == "/m/b/x (1).jpg"


def test_the_deepest_folder_wins():
    m = PathMap(dirs={"/m/a": "/m/z", "/m/a/b": "/m/y"})
    assert m.apply("/m/a/b/x") == "/m/y/x"


def test_inverted_takes_every_path_back():
    m = PathMap(dirs={"/m/a": "/m/b"}, files={"/m/a/x.jpg": "/m/b/x (1).jpg"})
    for path in ("/m/a", "/m/a/x.jpg", "/m/a/sub/y.jpg"):
        assert m.inverted().apply(m.apply(path)) == path


def _add(db, *rows):
    db.add_all(rows)
    db.flush()
    return rows


def _libraries(db, path="/m"):
    video = Library(name="v", path=path)
    image = ImageLibrary(name="i", path=path)
    audio = AudioLibrary(name="a", path=path)
    _add(db, video, image, audio)
    return video, image, audio


def _file(library, path, **extra):
    return File(library_id=library.id, path=path, filename=path.rsplit("/", 1)[-1], **extra)


def test_repath_keeps_ids_and_measurements(fs_db):
    with fs_db() as db:
        video, _, _ = _libraries(db)
        (row,) = _add(db, _file(video, "/m/a/x.mp4", byte_hash="h"))
        row_id = row.id
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
        db.commit()
    with fs_db() as db:
        row = db.get_one(File, row_id)
        assert (row.path, row.byte_hash) == ("/m/b/x.mp4", "h")


def test_repath_renamed_file_updates_filename(fs_db):
    with fs_db() as db:
        video, image, audio = _libraries(db)
        rows = _add(
            db,
            _file(video, "/m/a/v.mp4"),
            ImageFile(
                library_id=image.id, path="/m/a/p.jpg", filename="p.jpg", extension="jpg", size=1
            ),
            AudioFile(library_id=audio.id, path="/m/a/s.mp3", filename="s.mp3"),
        )
        repath_main(
            db,
            PathMap(
                files={
                    "/m/a/v.mp4": "/m/b/v (1).mp4",
                    "/m/a/p.jpg": "/m/b/p (1).jpg",
                    "/m/a/s.mp3": "/m/b/s (1).mp3",
                }
            ),
        )
        assert [(r.path, r.filename) for r in rows] == [
            ("/m/b/v (1).mp4", "v (1).mp4"),
            ("/m/b/p (1).jpg", "p (1).jpg"),
            ("/m/b/s (1).mp3", "s (1).mp3"),
        ]


def test_repath_moving_row_beats_a_row_already_at_the_target(fs_db, tmp_path):
    with fs_db() as db:
        video, image, audio = _libraries(db)
        moving = _add(
            db,
            _file(video, "/m/a/v.mp4"),
            ImageFile(
                library_id=image.id, path="/m/a/p.jpg", filename="p.jpg", extension="jpg", size=1
            ),
            AudioFile(library_id=audio.id, path="/m/a/s.mp3", filename="s.mp3"),
            Backup(
                kind="video", backup_path="/m/a/o.mp4", original_path="/m/a/v.mp4", backup_size=1
            ),
        )
        stale = _add(
            db,
            _file(video, "/m/b/v.mp4"),
            ImageFile(
                library_id=image.id, path="/m/b/p.jpg", filename="p.jpg", extension="jpg", size=1
            ),
            AudioFile(library_id=audio.id, path="/m/b/s.mp3", filename="s.mp3"),
            Backup(
                kind="video", backup_path="/m/b/o.mp4", original_path="/m/b/v.mp4", backup_size=1
            ),
        )
        _add(db, ImageDetection(image_id=stale[1].id, label="x", confidence=1.0))
        stale_ids = [(type(r), r.id) for r in stale]
        thumb = tmp_path / "thumbs" / "image" / f"{stale[1].id}.480.webp"
        thumb.parent.mkdir()
        thumb.write_bytes(b"t")
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
        db.commit()
        assert [r.path for r in moving[:3]] == ["/m/b/v.mp4", "/m/b/p.jpg", "/m/b/s.mp3"]
        assert moving[3].backup_path == "/m/b/o.mp4"
        assert [db.get(model, i) for model, i in stale_ids] == [None] * 4
        assert db.query(ImageDetection).count() == 0
        assert not thumb.exists()


def test_repath_drops_the_thumbnails_of_the_rows_it_removes(fs_db, monkeypatch):
    dropped = []
    monkeypatch.setattr(thumbs, "drop", lambda kind, i: dropped.append((kind, i)))
    monkeypatch.setattr(originals, "drop_thumbnail", lambda i: dropped.append(("original", i)))
    with fs_db() as db:
        video, _, _ = _libraries(db)
        rows = _add(
            db,
            _file(video, "/m/a/v.mp4"),
            _file(video, "/m/b/v.mp4"),
            Backup(kind="video", backup_path="/m/a/o.mp4", original_path="/m/o", backup_size=1),
            Backup(kind="video", backup_path="/m/b/o.mp4", original_path="/m/o", backup_size=1),
        )
        expected = [("video", rows[1].id), ("original", rows[3].id)]
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
    assert dropped == expected


def test_repath_originals_shows_and_settings(fs_db):
    with fs_db() as db:
        folder = LibraryFolder(
            name="f", path="/m/a", obs_media_start="/m/a/p", obs_audio_start="/m/a/s"
        )
        _add(db, folder)
        video, image, audio = _libraries(db, "/m/a")
        (photo, backup, show) = _add(
            db,
            ImageFile(
                library_id=image.id,
                path="/m/a/p.heic",
                filename="p.heic",
                extension="heic",
                size=1,
                live_clip="/m/a/p.mov",
            ),
            Backup(
                kind="image",
                backup_path="/m/a/_originals/image/p.heic",
                original_path="/m/a/p.heic",
                result_path="/m/a/p.jpg",
                clip_backup_path="/m/a/_originals/image/p.mov",
                backup_size=1,
            ),
            Show(name="s", folder="/m/a/show"),
        )
        (episode,) = _add(db, ShowVideo(show_id=show.id, video_id="v", path="/m/a/show/e.mp4"))
        _add(
            db,
            Setting(key="shows_base_dir", value="/m/a"),
            Setting(key="download_dir", value="/m/a/dl"),
            Setting(key="organize_root", value="/m/a"),
            Setting(key="audio_controls_root", value="/m/a/ac"),
            Setting(key="gallery_list_dirs", value=json.dumps({"l": "/m/a/g", "k": "/other"})),
            Setting(key="gallery_options", value=json.dumps({"baseDir": "/m/a/g", "keep": 1})),
        )
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
        db.commit()

        assert photo.live_clip == "/m/b/p.mov"
        assert backup.backup_path == "/m/b/_originals/image/p.heic"
        assert backup.original_path == "/m/b/p.heic"
        assert backup.result_path == "/m/b/p.jpg"
        assert backup.clip_backup_path == "/m/b/_originals/image/p.mov"
        assert folder.path == "/m/b"
        assert folder.obs_media_start == "/m/b/p"
        assert folder.obs_audio_start == "/m/b/s"
        assert (video.path, image.path, audio.path) == ("/m/b", "/m/b", "/m/b")
        assert show.folder == "/m/b/show"
        assert episode.path == "/m/b/show/e.mp4"
        assert get_setting(db, "shows_base_dir", "") == "/m/b"
        assert get_setting(db, "download_dir", "") == "/m/b/dl"
        assert get_setting(db, "organize_root", "") == "/m/b"
        assert get_setting(db, "audio_controls_root", "") == "/m/b/ac"
        assert json.loads(get_setting(db, "gallery_list_dirs", "")) == {
            "l": "/m/b/g",
            "k": "/other",
        }
        assert json.loads(get_setting(db, "gallery_options", "")) == {
            "baseDir": "/m/b/g",
            "keep": 1,
        }


def test_merged_folders_move_folder_values_but_no_file_rows(fs_db, obs_db):
    moves = PathMap(files={"/m/a/x.mp4": "/m/b/x.mp4"}, folders={"/m/a": "/m/b"})
    with fs_db() as db:
        video, _, _ = _libraries(db)
        folder = LibraryFolder(name="f", path="/m/a/nested", obs_media_start="/m/a/nested/p")
        show = Show(name="s", folder="/m/a/show")
        library = Library(name="n", path="/m/a/nested")
        _add(db, folder, show, library, Setting(key="organize_root", value="/m/a"))
        moved, stale = _add(db, _file(video, "/m/a/x.mp4"), _file(video, "/m/a/gone.mp4"))
        obs_db.add_all(
            [
                ObsLibAlias(folder_id=1, folder="a", name="A"),
                ObsLibCover(folder_id=1, folder="a", cover_rel_path="a/x.mp4"),
            ]
        )
        obs_db.commit()

        repath_main(db, moves)
        repath_observatory(obs_db, [(1, "/m")], moves)
        obs_db.commit()

        assert (moved.path, stale.path) == ("/m/b/x.mp4", "/m/a/gone.mp4")
        assert (folder.path, folder.obs_media_start) == ("/m/b/nested", "/m/b/nested/p")
        assert (library.path, show.folder) == ("/m/b/nested", "/m/b/show")
        assert get_setting(db, "organize_root", "") == "/m/b"
        assert [(r.folder, r.name) for r in obs_db.query(ObsLibAlias)] == [("b", "A")]
        assert [(r.folder, r.cover_rel_path) for r in obs_db.query(ObsLibCover)] == [
            ("b", "b/x.mp4")
        ]


def test_inverted_takes_merged_folders_back():
    m = PathMap(folders={"/m/a": "/m/b"})
    assert m.inverted() == PathMap(folders={"/m/b": "/m/a"}, fresh=frozenset({"/m/a"}))


def test_repath_leaves_unreadable_settings_alone(fs_db):
    with fs_db() as db:
        _add(
            db,
            Setting(key="gallery_list_dirs", value="not json"),
            Setting(key="gallery_options", value="[1]"),
        )
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
        assert get_setting(db, "gallery_list_dirs", "") == "not json"
        assert get_setting(db, "gallery_options", "") == "[1]"


def test_repath_never_deletes_a_library_at_the_target(fs_db):
    with fs_db() as db:
        _add(db, LibraryFolder(name="a", path="/m/a"), LibraryFolder(name="b", path="/m/b"))
        with pytest.raises(IntegrityError):
            repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))


def test_repath_does_not_commit(fs_db):
    with fs_db() as db:
        _add(db, Setting(key="organize_root", value="/m/a"))
        db.commit()
        repath_main(db, PathMap(dirs={"/m/a": "/m/b"}))
        db.rollback()
        assert get_setting(db, "organize_root", "") == "/m/a"


def test_a_stale_source_row_leaves_the_live_destination_row(fs_db):
    with fs_db() as db:
        video, _, _ = _libraries(db)
        stale, live, moved = _add(
            db,
            _file(video, "/m/a/gone.mp4"),
            _file(video, "/m/b/gone.mp4"),
            _file(video, "/m/a/x.mp4"),
        )
        repath_main(db, PathMap(files={"/m/a/x.mp4": "/m/b/x.mp4"}))
        db.commit()
        assert db.query(File).count() == 3
        assert [r.path for r in (stale, live, moved)] == [
            "/m/a/gone.mp4",
            "/m/b/gone.mp4",
            "/m/b/x.mp4",
        ]


@pytest.mark.parametrize("kind", ["dirs", "files"])
@pytest.mark.parametrize(("form", "twin_form"), [("NFC", "NFD"), ("NFD", "NFC")])
def test_repath_leaves_a_look_alike_on_disk_alone(fs_db, tmp_path, form, twin_form, kind):
    folder, twin = (tmp_path / unicodedata.normalize(f, "Café") for f in (form, twin_form))
    for directory in (folder, twin):
        directory.mkdir()
        (directory / "x.mp4").write_bytes(b"v")
    target = tmp_path / "Bar"
    if kind == "dirs":
        moves = PathMap(dirs={str(folder): str(target)})
        folder.rename(target)
    else:
        target.mkdir()
        moves = PathMap(files={str(folder / "x.mp4"): str(target / "x.mp4")})
        (folder / "x.mp4").rename(target / "x.mp4")
    with fs_db() as db:
        video, _, _ = _libraries(db, str(tmp_path))
        moved, kept = _add(db, _file(video, f"{folder}/x.mp4"), _file(video, f"{twin}/x.mp4"))
        repath_main(db, moves)
        db.commit()
        assert (moved.path, kept.path) == (f"{target}/x.mp4", f"{twin}/x.mp4")


def test_repath_matches_another_spelling_that_has_no_file_of_its_own(fs_db, tmp_path):
    stored = tmp_path / unicodedata.normalize("NFD", "Café")
    key = tmp_path / unicodedata.normalize("NFC", "Café")
    with fs_db() as db:
        video, _, _ = _libraries(db, str(tmp_path))
        (row,) = _add(db, _file(video, f"{stored}/x.mp4"))
        repath_main(db, PathMap(dirs={str(key): str(tmp_path / "Bar")}))
        assert row.path == f"{tmp_path}/Bar/x.mp4"


def test_repath_twice_changes_nothing_the_second_time(fs_db):
    moves = PathMap(dirs={"/m/a": "/m/b"}, files={"/m/a/x.mp4": "/m/b/x (1).mp4"})
    with fs_db() as db:
        video, _, _ = _libraries(db)
        _add(
            db,
            _file(video, "/m/a/x.mp4"),
            _file(video, "/m/a/y.mp4"),
            Setting(key="organize_root", value="/m/a"),
            Setting(key="gallery_options", value=json.dumps({"baseDir": "/m/a/g"})),
        )
        repath_main(db, moves)
        db.commit()

        def snapshot():
            return (
                sorted((f.id, f.path, f.filename) for f in db.query(File)),
                sorted((s.key, s.value) for s in db.query(Setting)),
            )

        first = snapshot()
        repath_main(db, moves)
        assert not db.dirty
        db.commit()
        assert snapshot() == first


def test_like_wildcards_are_literal(fs_db):
    with fs_db() as db:
        video, _, _ = _libraries(db)
        rows = _add(db, _file(video, "/m/50%_off/x"), _file(video, "/m/50XYoff/x"))
        repath_main(db, PathMap(dirs={"/m/50%_off": "/m/sale"}))
        assert [r.path for r in rows] == ["/m/sale/x", "/m/50XYoff/x"]


def test_every_path_column_is_handled_or_exempt():
    pattern = re.compile(r"path|dir|folder|start|clip")
    found = {
        f"{t.name}.{c.name}"
        for t in Base.metadata.sorted_tables
        for c in t.columns
        if pattern.search(c.name) and isinstance(c.type, String | Text)
    }
    assert found <= HANDLED | set(EXEMPT)
