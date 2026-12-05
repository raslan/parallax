"""A file with several backups (`<stem>`, `<stem>_<id>`, `<stem>_<id>_<n>`): they list, restore and
delete as backups of that one file, and no restore ever loses any version. Real files, real DB; only
the re-probe and the stats write are stubbed."""

import itertools
import os
import time
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File, FileStatus
from app.models.library import Library
from app.services import originals_common as oc
from app.services.audio_scanner import AUDIO_EXTENSIONS
from app.services.originals_common import OriginalsKind
from app.services.scanner import VIDEO_EXTENSIONS


@pytest.fixture(autouse=True)
def no_stats(monkeypatch):
    monkeypatch.setattr(oc.stats, "record_restore", lambda *a: None)


@pytest.fixture
def db(fs_db):
    s = fs_db()
    yield s
    s.close()


def _write(path, content: str) -> str:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(content)
    time.sleep(0.02)  # backups are ordered by when they were moved; keep that distinct
    return str(path)


def _contents(root) -> list[str]:
    return sorted(p.read_text() for p in root.rglob("*") if p.is_file())


@pytest.fixture(params=["video", "audio"])
def media(request, db, tmp_path):
    video = request.param == "video"
    root = tmp_path / "lib"
    root.mkdir()
    kind = OriginalsKind(
        library_model=Library if video else AudioLibrary,
        file_model=File if video else AudioFile,
        rescan_fn=lambda db, f: None,
        route_prefix="/originals",
        media=request.param,
        reset_at_field="transcoded_at" if video else "compressed_at",
        extensions=VIDEO_EXTENSIONS if video else AUDIO_EXTENSIONS,
        dotted_extension=not video,
    )
    library = kind.library_model(name="L", path=str(root))
    db.add(library)
    db.commit()

    def row(name):
        ext = os.path.splitext(name)[1]
        made = kind.file_model(
            library_id=library.id,
            path=str(root / name),
            filename=name,
            extension=ext if not video else ext.lstrip("."),
            size=1,
            status=FileStatus.DONE,
        )
        db.add(made)
        db.commit()
        return made

    return SimpleNamespace(
        kind=kind,
        root=root,
        library=library,
        row=row,
        ext=".mp4" if video else ".mp3",
        other=".mkv" if video else ".flac",
    )


def _three_backups(media):
    """The true original, then what two later jobs each replaced, then what is there now."""
    ext = media.ext
    current = _write(media.root / f"movie{ext}", "current")
    row = media.row(f"movie{ext}")
    backups = media.root / "_originals"
    return SimpleNamespace(
        current=current,
        row=row,
        true=_write(backups / f"movie{ext}", "true original"),
        second=_write(backups / f"movie_{row.id}{ext}", "second"),
        third=_write(backups / f"movie_{row.id}_1{ext}", "third"),
    )


EVERYTHING = sorted(["current", "true original", "second", "third"])


def test_every_backup_lists_against_the_one_file(db, media):
    made = _three_backups(media)

    entries = oc.scan_library_originals(media.kind, media.library, db)

    assert sorted(e["path"] for e in entries) == sorted([made.true, made.second, made.third])
    assert {e["current_path"] for e in entries} == {made.current}


def test_deleting_one_backup_leaves_the_others_listed_and_restorable(db, media):
    made = _three_backups(media)

    oc.delete_original(db, made.second)

    entries = oc.scan_library_originals(media.kind, media.library, db)
    assert {e["current_path"] for e in entries} == {made.current}
    assert oc.restore_one(media.kind, db, made.third) == made.current


def test_a_suffixed_backup_restores_under_the_files_own_name(db, media):
    made = _three_backups(media)

    restored = oc.restore_one(media.kind, db, made.second)

    assert restored == made.current
    assert (media.root / f"movie{media.ext}").read_text() == "second"
    db.refresh(made.row)
    assert made.row.path == made.current and made.row.status == FileStatus.UNKNOWN
    assert _contents(media.root) == EVERYTHING  # what was replaced is a backup now


@pytest.mark.parametrize("order", list(itertools.permutations(["true", "second", "third"])))
def test_restoring_one_after_another_never_loses_a_version(db, media, order):
    made = _three_backups(media)

    for which in order:
        oc.restore_one(media.kind, db, getattr(made, which))
        assert _contents(media.root) == EVERYTHING
        entries = oc.scan_library_originals(media.kind, media.library, db)
        assert {e["current_path"] for e in entries} == {made.current}


def test_the_only_backup_still_replaces_the_current_file(db, media):
    current = _write(media.root / f"movie{media.ext}", "current")
    media.row(f"movie{media.ext}")
    backup = _write(media.root / "_originals" / f"movie{media.ext}", "true original")

    oc.restore_one(media.kind, db, backup)

    assert _contents(media.root) == ["true original"] and os.path.exists(current)


def test_restore_all_brings_back_the_oldest_of_each_file(db, media):
    made = _three_backups(media)
    other = _write(media.root / f"b{media.ext}", "b current")
    other_backup = _write(media.root / "_originals" / f"b{media.ext}", "b original")

    result = oc.restore_batch(media.kind, db, [made.third, other_backup, made.second, made.true])

    assert (media.root / f"movie{media.ext}").read_text() == "true original"
    assert open(other).read() == "b original"
    assert result["restored"] == 2
    assert sorted(f["path"] for f in result["failed"]) == sorted([made.second, made.third])
    assert all("older backup" in f["error"] for f in result["failed"])
    assert _contents(media.root) == sorted([*EVERYTHING, "b original"])


def test_restore_all_goes_by_age_not_by_name(db, media):
    """The unsuffixed name is free again once its backup is gone, so a later one can take it."""
    current = _write(media.root / f"movie{media.ext}", "current")
    row = media.row(f"movie{media.ext}")
    older = _write(media.root / "_originals" / f"movie_{row.id}{media.ext}", "older")
    newer = _write(media.root / "_originals" / f"movie{media.ext}", "newer")

    oc.restore_batch(media.kind, db, [newer, older])

    assert open(current).read() == "older"


def test_a_name_that_could_be_either_files_backup_is_refused(db, media):
    """`movie_<id>` where `<id>` is `movie`'s row, next to a real file called `movie_<id>`."""
    _write(media.root / f"movie{media.ext}", "movie")
    row = media.row(f"movie{media.ext}")
    name = f"movie_{row.id}{media.ext}"
    _write(media.root / name, "its own file")
    backup = _write(media.root / "_originals" / name, "backup")
    before = _contents(media.root)

    with pytest.raises(HTTPException) as e:
        oc.restore_one(media.kind, db, backup)

    assert e.value.status_code == 409
    assert _contents(media.root) == before
    (entry,) = oc.scan_library_originals(media.kind, media.library, db)
    assert entry["current_path"] is None


def test_a_number_that_is_not_the_rows_id_is_part_of_the_name(db, media):
    _write(media.root / f"movie{media.ext}", "movie")
    row = media.row(f"movie{media.ext}")
    backup = _write(media.root / "_originals" / f"movie_{row.id + 40}{media.ext}", "backup")

    restored = oc.restore_one(media.kind, db, backup)

    assert restored == str(media.root / f"movie_{row.id + 40}{media.ext}")
    assert _contents(media.root) == ["backup", "movie"]


def test_a_sibling_no_job_made_is_not_deleted(db, media):
    """`movie.mp4` was removed and `movie.mkv` kept (Duplicates): the kept one is not a result."""
    ext, other = (".mp4", ".mkv") if media.ext == ".mp4" else (".mp3", ".flac")
    kept = _write(media.root / f"movie{other}", "kept")
    row = media.row(f"movie{other}")
    backup = _write(media.root / "_originals" / f"movie{ext}", "removed")
    (entry,) = oc.scan_library_originals(media.kind, media.library, db)
    assert entry["current_path"] is None

    oc.restore_one(media.kind, db, backup)

    assert _contents(media.root) == ["kept", "removed"]
    db.refresh(row)
    assert row.path == kept and row.status == FileStatus.DONE


@pytest.mark.parametrize("compressed", [True, False], ids=["stamped", "unstamped"])
def test_audio_of_another_extension_is_never_deleted_by_a_restore(db, media, compressed):
    """`song.flac` is in `_originals/` and `song.mp3` beside it. A stamped one may be Compress's
    result, or a duplicate that was kept after an earlier job; an unstamped one is not a result,
    so it stays where it is."""
    if media.kind.media != "audio":
        pytest.skip("video rows carry no such stamp")
    _write(media.root / "song.mp3", "mp3")
    row = media.row("song.mp3")
    row.compressed_at = datetime(2026, 1, 1) if compressed else None
    db.commit()
    backup = _write(media.root / "_originals" / "song.flac", "flac")

    oc.restore_one(media.kind, db, backup)

    kept = media.root / ("_originals" if compressed else "") / "song.mp3"
    assert kept.read_text() == "mp3"
    assert (media.root / "song.flac").read_text() == "flac"


def test_a_name_differing_only_by_case_is_never_deleted_by_a_restore(db, media):
    """Duplicates keeps `track.mp3` and removes `track.MP3`: the extensions read as the same."""
    _write(media.root / f"track{media.ext}", "kept")
    media.row(f"track{media.ext}")
    backup = _write(media.root / "_originals" / f"track{media.ext.upper()}", "removed")

    oc.restore_one(media.kind, db, backup)

    assert _contents(media.root) == ["kept", "removed"]


def test_listing_reads_no_other_backup_when_its_own_vouches(db, media, monkeypatch):
    """Reading them all for every entry made the list quadratic in the size of the folder."""
    was, made = (".webm", ".mkv") if media.ext == ".mp4" else (".flac", ".mp3")
    _write(media.root / f"movie{made}", "result")
    row = media.row(f"movie{made}")
    if media.kind.media == "audio":
        row.compressed_at = datetime(2026, 1, 1)
        db.commit()
    _write(media.root / "_originals" / f"movie{was}", "original")

    def unwanted(*args):
        raise AssertionError("read the other backups")

    monkeypatch.setattr(oc, "_other_backups", unwanted)

    (entry,) = oc.scan_library_originals(media.kind, media.library, db)

    assert entry["current_path"] == str(media.root / f"movie{made}")


def test_with_two_possible_results_neither_is_deleted(db, media):
    ext, results = (
        (".avi", [".mkv", ".mp4"]) if media.ext == ".mp4" else (".flac", [".mp3", ".opus"])
    )
    for result in results:
        _write(media.root / f"song{result}", result)
        media.row(f"song{result}")
    backup = _write(media.root / "_originals" / f"song{ext}", "backup")

    oc.restore_one(media.kind, db, backup)

    assert _contents(media.root) == sorted([*results, "backup"])


@pytest.mark.parametrize("batch", [False, True])
def test_a_video_of_another_container_is_never_deleted_by_a_restore(db, media, batch):
    """Duplicates keeps `movie.mkv` and removes `movie.webm`: on disk that looks exactly like a
    Compress result, and nothing on a video row tells the two apart."""
    if media.kind.media != "video":
        pytest.skip("an audio result carries Compress's stamp")
    _write(media.root / "movie.mkv", "kept duplicate")
    media.row("movie.mkv")
    backup = _write(media.root / "_originals" / "movie.webm", "removed duplicate")

    if batch:
        assert oc.restore_batch(media.kind, db, [backup])["restored"] == 1
    else:
        oc.restore_one(media.kind, db, backup)

    assert (media.root / "movie.webm").read_text() == "removed duplicate"
    assert (media.root / "_originals" / "movie.mkv").read_text() == "kept duplicate"


def test_a_chain_through_a_changed_container_keeps_every_version(db, media):
    """webm compressed to mkv, then the mkv trimmed (audio: flac to mp3, then the mp3)."""
    first, then = (".webm", ".mkv") if media.ext == ".mp4" else (".flac", ".mp3")
    _write(media.root / f"movie{then}", "current")
    row = media.row(f"movie{then}")
    true = _write(media.root / "_originals" / f"movie{first}", "true original")
    middle = _write(media.root / "_originals" / f"movie{then}", "middle")

    assert oc.restore_batch(media.kind, db, [middle, true])["restored"] == 1
    assert (media.root / f"movie{first}").read_text() == "true original"
    db.refresh(row)
    assert row.path == str(media.root / f"movie{first}")

    oc.restore_one(media.kind, db, middle)

    assert (media.root / f"movie{then}").read_text() == "middle"
    assert _contents(media.root) == ["current", "middle", "true original"]


def test_a_failed_restore_puts_the_current_file_back(db, media, monkeypatch):
    made = _three_backups(media)
    real = oc.shutil.move

    def failing(src, dst):
        if str(src) == made.second:
            raise OSError("disk fault")
        return real(src, dst)

    monkeypatch.setattr(oc.shutil, "move", failing)

    with pytest.raises(OSError):
        oc.restore_one(media.kind, db, made.second)

    assert open(made.current).read() == "current"
    assert _contents(media.root) == EVERYTHING


def test_restore_all_never_touches_the_duplicate_that_was_kept(db, media):
    """Duplicates keeps one format and removes two: the two backups share the kept file's stem,
    and neither makes it a version of the other."""
    kept_ext, removed = (
        (".mkv", [".mp4", ".m4v"]) if media.ext == ".mp4" else (".flac", [".mp3", ".m4a"])
    )
    kept = _write(media.root / f"track{kept_ext}", "kept")
    row = media.row(f"track{kept_ext}")
    backups = [_write(media.root / "_originals" / f"track{ext}", ext) for ext in removed]

    entries = oc.scan_library_originals(media.kind, media.library, db)
    assert [e["current_path"] for e in entries] == [None, None]

    assert oc.restore_batch(media.kind, db, backups) == {"restored": 2, "failed": []}

    assert sorted(p.name for p in media.root.iterdir()) == sorted(
        [f"track{kept_ext}", *(f"track{ext}" for ext in removed)]
    )
    assert open(kept).read() == "kept"
    db.refresh(row)
    assert row.path == kept and row.status == FileStatus.DONE
