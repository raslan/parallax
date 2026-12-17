import os

import pytest

from app.models.show import Show, ShowSeason, ShowVideo, ShowVideoState
from app.services import artwork, show_files


@pytest.fixture(autouse=True)
def _no_frames(monkeypatch):
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])


@pytest.fixture
def show(db, tmp_path):
    s = Show(name="Alpha", folder=str(tmp_path / "Alpha"))
    db.add(s)
    db.flush()
    os.makedirs(s.folder)
    return s


def make(db, show, tmp_path, *, title="First", season=1, episode=3, date="2025-03-04", vid=None):
    src = tmp_path / "stage" / f"{episode}.mp4"
    src.parent.mkdir(exist_ok=True)
    src.write_bytes(b"clip")
    v = ShowVideo(
        show_id=show.id,
        video_id=vid or f"id{episode}",
        title=title,
        upload_date=date,
        season=season,
        episode=episode,
        state=ShowVideoState.DOWNLOADING,
    )
    db.add(v)
    db.flush()
    return v, str(src)


def test_file_video_writes_nfo_and_names_sxxexx(db, show, tmp_path):
    v, src = make(db, show, tmp_path)
    final = show_files.file_video(db, show, v, src)
    assert os.path.basename(final) == "Alpha - S01E03 - First.mp4"
    assert os.path.dirname(final) == os.path.join(show.folder, "Season 01")
    assert open(final, "rb").read() == b"clip" and not os.path.exists(src)
    nfo = open(final[:-4] + ".nfo").read()
    assert "<aired>2025-03-04</aired>" in nfo and "<episode>3</episode>" in nfo
    assert os.path.isfile(os.path.join(show.folder, "tvshow.nfo"))
    assert v.path == final


def test_pending_dir_has_ignore_markers(tmp_path):
    pending = show_files.pending_dir(str(tmp_path))
    assert pending == str(tmp_path / ".pending")
    assert os.path.isfile(os.path.join(pending, ".ignore"))
    assert os.path.isfile(os.path.join(pending, ".nomedia"))


def test_title_missing_falls_back_to_episode_number(db, show, tmp_path):
    v, src = make(db, show, tmp_path, title="", date=None)
    final = show_files.file_video(db, show, v, src)
    assert os.path.basename(final) == "Alpha - S01E03 - Episode 3.mp4"
    assert "<aired>" not in open(final[:-4] + ".nfo").read()


def test_season_nfo_written_once_with_registry_title(db, show, tmp_path):
    db.add(ShowSeason(show_id=show.id, season=1, key="uploader:Up", title="Uploader One"))
    db.flush()
    a, src_a = make(db, show, tmp_path, episode=1)
    show_files.file_video(db, show, a, src_a)
    season_nfo = os.path.join(show.folder, "Season 01", "season.nfo")
    assert "Uploader One" in open(season_nfo).read()
    open(season_nfo, "w").write("kept")
    b, src_b = make(db, show, tmp_path, episode=2)
    show_files.file_video(db, show, b, src_b)
    assert open(season_nfo).read() == "kept"


def test_write_metadata_off_skips_show_nfo_and_artwork(db, show, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: calls.append(a) or [])
    show.write_metadata = False
    v, src = make(db, show, tmp_path)
    show_files.file_video(db, show, v, src)
    assert not os.path.exists(os.path.join(show.folder, "tvshow.nfo")) and calls == []


def test_artwork_is_written_once(db, show, tmp_path, monkeypatch):
    poster = os.path.join(show.folder, "poster.jpg")
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [(poster, b"jpg-one")])
    a, src_a = make(db, show, tmp_path, episode=1)
    show_files.file_video(db, show, a, src_a)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [(poster, b"jpg-two")])
    b, src_b = make(db, show, tmp_path, episode=2)
    show_files.file_video(db, show, b, src_b)
    assert open(poster, "rb").read() == b"jpg-one"


def test_subtitle_sidecar_moves_with_the_video(db, show, tmp_path):
    v, src = make(db, show, tmp_path)
    (tmp_path / "stage" / "3.en.vtt").write_text("WEBVTT")
    final = show_files.file_video(db, show, v, src)
    assert os.path.isfile(final[:-4] + ".en.vtt")


def test_existing_file_is_never_overwritten(db, show, tmp_path):
    a, src_a = make(db, show, tmp_path)
    first = show_files.file_video(db, show, a, src_a)
    b, src_b = make(db, show, tmp_path, vid="other")
    second = show_files.file_video(db, show, b, src_b)
    assert first != second and os.path.isfile(first) and os.path.isfile(second)


def _staged(db, show, tmp_path, title, episode, extra=()):
    folder = tmp_path / "stage"
    folder.mkdir(exist_ok=True)
    (folder / f"{title}.mp4").write_bytes(b"clip")
    for suffix in extra:
        (folder / f"{title}{suffix}").write_text("sub")
    v = ShowVideo(show_id=show.id, video_id=f"id{episode}", title=title, season=1, episode=episode)
    db.add(v)
    db.flush()
    return v, str(folder / f"{title}.mp4")


def test_artwork_is_not_generated_when_every_file_exists(db, show, tmp_path, monkeypatch):
    calls = []

    def generate(video, folder, title, season):
        calls.append(video)
        return [(p, b"jpg") for p, _ in artwork.artwork_paths(folder, season)]

    monkeypatch.setattr(artwork, "generate_show_artwork", generate)
    for episode in (1, 2):
        v, src = make(db, show, tmp_path, episode=episode)
        show_files.file_video(db, show, v, src)
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("show_name", "title"),
    [("A" * 250, "B" * 250), ("S" * 250, "題" * 200), ("題" * 80, "ü" * 200)],
    ids=["ascii", "cjk-title", "cjk-show"],
)
def test_long_names_are_trimmed_to_fit_the_filesystem(db, tmp_path, show_name, title):
    s = Show(name=show_name, folder=str(tmp_path / "Long"))
    db.add(s)
    db.flush()
    os.makedirs(s.folder)
    for episode in (1, 2):
        v = ShowVideo(show_id=s.id, video_id=f"i{episode}", title=title, season=1, episode=episode)
        db.add(v)
        stage = tmp_path / f"stage{episode}"
        stage.mkdir()
        (stage / "clip.mp4").write_bytes(b"clip")
        (stage / "clip.zh-Hans.srt").write_text("sub")
        final = show_files.file_video(db, s, v, str(stage / "clip.mp4"))
    names = os.listdir(os.path.dirname(final))
    assert len(names) >= 6 and all(len(n.encode()) <= 255 for n in names)
    assert os.path.isfile(final)


@pytest.mark.parametrize(("mine", "other"), [("Ep. 1", "Ep. 1.5"), ("Foo", "Foo.Bar")])
def test_a_subtitle_of_a_longer_titled_video_is_not_taken(db, show, tmp_path, mine, other):
    a, src_a = _staged(db, show, tmp_path, mine, 1, [".en.srt"])
    b, src_b = _staged(db, show, tmp_path, other, 2, [".en.srt", ".srt"])
    final = show_files.file_video(db, show, a, src_a)
    stem = os.path.splitext(final)[0]
    assert os.path.isfile(stem + ".en.srt") and not os.path.exists(stem + ".srt")
    stage = os.listdir(tmp_path / "stage")
    assert sorted(stage) == sorted(f"{other}{x}" for x in (".mp4", ".en.srt", ".srt"))
    final_b = show_files.file_video(db, show, b, src_b)
    assert os.path.isfile(os.path.splitext(final_b)[0] + ".srt")
