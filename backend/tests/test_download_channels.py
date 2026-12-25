"""Where a pasted channel, playlist or video link puts its files on the Downloads page."""

import json
import os
import subprocess

import pytest
from sqlalchemy.orm import Session

import app.api.downloads as mod
from app.models.download import Download, DownloadStatus
from app.services import ytdlp
from app.services.downloader import build_ytdlp_cmd, output_stem

SITE = "https://www.youtube.com"
CHANNEL_ID = "UCpaperlantern"
ROOT = f"{SITE}/@paperlantern"
PLAYLIST = f"{SITE}/playlist?list=PLkites"
VIDEO = f"{SITE}/watch?v=solo"


def _video(video_id: str, title: str) -> dict:
    url = f"{SITE}/watch?v={video_id}"
    return {"_type": "url", "ie_key": "Youtube", "id": video_id, "title": title, "url": url}


def _tab(name: str, *videos: dict) -> dict:
    return {
        "_type": "playlist",
        "id": CHANNEL_ID,
        "title": f"Paper Lantern - {name}",
        "channel": "Paper Lantern",
        "channel_id": CHANNEL_ID,
        "webpage_url": f"{ROOT}/{name.lower()}",
        "entries": list(videos),
    }


VIDEOS = _tab("Videos", _video("v1", "Folding"), _video("v2", "Glue"))
SHORTS = _tab("Shorts", _video("s1", "Quick fold"))


def _root(ident: str) -> dict:
    return _tab("Videos") | {"id": ident, "title": "Paper Lantern", "entries": [VIDEOS, SHORTS]}


DUMPS = {
    ROOT: _root("@paperlantern"),
    f"{SITE}/c/PaperLanternTV": _root("PaperLanternTV"),
    f"{SITE}/channel/{CHANNEL_ID}": _root(CHANNEL_ID),
    f"{ROOT}/videos": VIDEOS,
    f"{ROOT}/shorts": SHORTS,
    PLAYLIST: {
        "_type": "playlist",
        "id": "PLkites",
        "title": "Kites - Videos",
        "channel": "Paper Lantern",
        "channel_id": CHANNEL_ID,
        "entries": [_video("k1", "Kite one"), _video("k2", "Kite two")],
    },
    VIDEO: {"_type": "video", "id": "solo", "title": "Solo", "channel": "Paper Lantern"},
}


@pytest.fixture(autouse=True)
def site(engine, monkeypatch):
    """The faked downloader: a dump per link; a link without one fails, `slow` ones time out."""
    with Session(engine) as s:
        s.query(Download).delete()
        s.commit()
    state = {"dumps": dict(DUMPS), "slow": set(), "timeouts": {}, "connections": []}

    def fake_run(args, timeout):
        url = args[-1]
        state["timeouts"][url] = timeout
        state["connections"].append(engine.pool.checkedout())
        if url in state["slow"]:
            raise subprocess.TimeoutExpired("downloader", timeout)
        dump = state["dumps"].get(url)
        return subprocess.CompletedProcess([], 0 if dump else 1, json.dumps(dump or ""), "")

    async def _noop(*a, **k):
        return None

    monkeypatch.setattr(ytdlp, "run", fake_run)
    monkeypatch.setattr(mod, "run_download", _noop)
    return state


@pytest.fixture
def paste(client, engine, tmp_path):
    def _paste(*urls: str, **options) -> list[Download]:
        body = {"urls": list(urls), "output_dir": str(tmp_path), **options}
        r = client.post("/api/downloads", json=body)
        assert r.status_code == 200
        with Session(engine) as s:
            rows = [s.get(Download, i) for i in r.json()["ids"]]
            s.expunge_all()
        return rows

    return _paste


def _template(row: Download) -> str:
    cmd = build_ytdlp_cmd(row.url, row.output_dir, json.loads(row.options))
    return cmd[cmd.index("-o") + 1]


@pytest.mark.parametrize(
    "url", [ROOT, f"{SITE}/c/PaperLanternTV", f"{SITE}/channel/{CHANNEL_ID}", f"{ROOT}/videos"]
)
def test_a_channel_link_gets_a_folder_named_after_the_channel(paste, tmp_path, url):
    rows = paste(url)
    assert {r.output_dir for r in rows} == {str(tmp_path / "Paper Lantern")}
    assert {r.playlist_title for r in rows} == {"Paper Lantern"}


def test_a_channel_root_queues_one_row_per_video_of_every_tab(paste):
    assert [(r.title, r.url) for r in paste(ROOT)] == [
        (v["title"], v["url"]) for v in (*VIDEOS["entries"], *SHORTS["entries"])
    ]


def test_every_link_to_one_channel_shares_its_folder(paste, tmp_path):
    rows = paste(ROOT, f"{ROOT}/videos") + paste(f"{ROOT}/shorts")
    assert {r.output_dir for r in rows} == {str(tmp_path / "Paper Lantern")}
    assert {r.playlist_id for r in rows} == {CHANNEL_ID}


def test_a_channel_queued_before_under_its_handle_keeps_its_folder(paste, engine, tmp_path):
    folder = tmp_path / "Paper Lantern"
    folder.mkdir()
    with Session(engine) as s:
        old = Download(url=ROOT, output_dir=str(folder), status=DownloadStatus.COMPLETED)
        old.playlist_id, old.playlist_title = "@paperlantern", "Paper Lantern"
        s.add(old)
        s.commit()
    assert {r.output_dir for r in paste(ROOT)} == {str(folder)}


def test_a_folder_named_after_a_tab_is_not_reused(paste, engine, tmp_path):
    with Session(engine) as s:
        old = Download(url="x", output_dir=str(tmp_path / "Paper Lantern - Videos"))
        old.playlist_id, old.playlist_title = CHANNEL_ID, "Paper Lantern - Videos"
        s.add(old)
        s.commit()
    assert {r.output_dir for r in paste(f"{ROOT}/videos")} == {str(tmp_path / "Paper Lantern")}


def test_a_playlist_keeps_its_title_and_its_folder(paste, tmp_path):
    rows = paste(PLAYLIST) + paste(PLAYLIST)
    assert {r.output_dir for r in rows} == {str(tmp_path / "Kites - Videos")}
    assert {r.playlist_id for r in rows} == {"PLkites"}


def test_a_playlist_does_not_take_a_folder_that_is_not_its_own(paste, tmp_path):
    (tmp_path / "Kites - Videos").mkdir()
    assert paste(PLAYLIST)[0].output_dir == str(tmp_path / "Kites - Videos (2)")


def test_a_single_video_stays_in_the_output_folder(paste, tmp_path):
    (row,) = paste(VIDEO)
    assert (row.output_dir, row.playlist_id) == (str(tmp_path), None)
    assert _template(row) == f"{tmp_path}/%(title)s.%(ext)s"


def test_same_titled_videos_get_different_names(paste, site):
    site["dumps"][ROOT] = _root("@paperlantern") | {
        "entries": [_tab("Videos", _video("a", "Live")), _tab("Shorts", _video("b", "Live"))]
    }
    suffixes = [json.loads(r.options)["_output_title_suffix"] for r in paste(ROOT)]
    assert suffixes == ["", " (1)"]


@pytest.fixture
def finish(engine):
    """Complete the queued rows, each with its file on disk."""

    def _finish(rows: list[Download]) -> None:
        with Session(engine) as s:
            for r in rows:
                path = f"{r.output_dir}/{output_stem(r)}.mp4"
                open(path, "w").close()
                row = s.get(Download, r.id)
                row.status, row.output_path = DownloadStatus.COMPLETED, path
            s.commit()

    return _finish


def _name(row: Download) -> str:
    return output_stem(row) or ""


def test_a_channel_pasted_again_queues_only_what_is_new(paste, finish, site):
    finish(paste(ROOT))
    assert paste(ROOT) == []
    site["dumps"][f"{ROOT}/videos"] = _tab("Videos", _video("v3", "Cutting"), *VIDEOS["entries"])
    assert [r.title for r in paste(f"{ROOT}/videos")] == ["Cutting"]


def test_a_channel_does_not_queue_a_video_that_is_still_waiting(paste):
    assert len(paste(ROOT, f"{ROOT}/videos")) == 3
    assert paste(ROOT) == []


@pytest.mark.parametrize("done", [True, False])
def test_a_new_video_with_a_used_title_gets_its_own_name(paste, finish, site, done):
    rows = paste(ROOT)
    if done:
        finish(rows)
    site["dumps"][f"{ROOT}/videos"] = _tab("Videos", _video("v3", "Glue"), *VIDEOS["entries"])
    assert [(r.url, _name(r)) for r in paste(f"{ROOT}/videos")] == [
        (f"{SITE}/watch?v=v3", "Glue (1)")
    ]


def test_a_deleted_video_is_fetched_again_and_a_converted_one_is_not(paste, finish, tmp_path):
    finish(paste(ROOT))
    folder = tmp_path / "Paper Lantern"
    (folder / "Glue.mp4").unlink()
    (folder / "Folding.mp4").rename(folder / "Folding.mkv")
    assert [_name(r) for r in paste(ROOT)] == ["Glue"]


def test_the_sound_of_a_channel_can_be_fetched_beside_its_videos(paste, finish):
    finish(paste(ROOT))
    assert len(paste(ROOT, audio_only=True)) == 3


def test_a_failed_video_is_queued_again(paste, engine):
    rows = paste(ROOT)
    with Session(engine) as s:
        s.get(Download, rows[0].id).status = DownloadStatus.FAILED
        s.commit()
    assert [r.title for r in paste(ROOT)] == ["Folding"]


def test_a_folder_filled_by_an_older_version_is_not_fetched_again(paste, engine, tmp_path):
    folder = tmp_path / "Paper Lantern"
    folder.mkdir()
    (folder / "Folding.mp4").touch()
    with Session(engine) as s:
        old = Download(url=f"{ROOT}/videos", output_dir=str(folder))
        old.status, old.output_path = DownloadStatus.COMPLETED, str(folder / "Folding.mp4")
        old.playlist_id, old.playlist_title = "@paperlantern", "Paper Lantern"
        s.add(old)
        s.commit()
    assert [r.title for r in paste(ROOT)] == ["Glue", "Quick fold"]


@pytest.mark.parametrize("url", [ROOT, f"{ROOT}/videos", ROOT.removeprefix("https://")])
@pytest.mark.parametrize("slow", [True, False])
def test_an_unread_channel_still_gets_its_own_folder(paste, site, tmp_path, url, slow):
    site["dumps"].clear()
    site["slow"] = {url} if slow else set()
    (row,) = paste(url, group_by_uploader=True)
    folder = "%(playlist_channel,playlist_uploader,playlist_title|)s"
    assert _template(row) == f"{tmp_path}/{folder}/%(title)s.%(ext)s"


def test_an_unread_link_uses_a_folder_only_if_it_is_a_playlist(paste, site, tmp_path):
    site["dumps"].clear()
    (row,) = paste(PLAYLIST)
    assert _template(row) == f"{tmp_path}/%(playlist_title|)s/%(title)s.%(ext)s"


def test_a_malformed_link_is_still_queued(paste, tmp_path):
    (row,) = paste("https://[broken/@paperlantern")
    assert (row.url, row.output_dir) == ("https://[broken/@paperlantern", str(tmp_path))


def test_retrying_an_unread_channel_keeps_its_folder(client, paste, engine, site):
    site["dumps"].clear()
    (row,) = paste(ROOT)
    with Session(engine) as s:
        s.get(Download, row.id).status = DownloadStatus.FAILED
        s.commit()
    new_id = client.post(f"/api/downloads/{row.id}/retry").json()["id"]
    with Session(engine) as s:
        assert _template(s.get(Download, new_id)) == _template(row)


def test_grouping_by_uploader_does_not_nest_a_channel_in_itself(paste, tmp_path):
    channel, playlist = paste(ROOT, group_by_uploader=True)[0], paste(PLAYLIST)[0]
    assert _template(channel) == f"{tmp_path}/Paper Lantern/%(title)s.%(ext)s"
    grouped = paste(PLAYLIST, group_by_uploader=True)[0]
    assert "%(uploader,channel,Unknown)s/" in _template(grouped)
    assert "%(uploader" not in _template(playlist)


def test_a_channels_playlists_page_keeps_grouping_by_uploader(paste, site):
    playlist = {"_type": "url", "ie_key": "YoutubeTab", "id": "PLkites", "title": "Kites"}
    page = _tab("Playlists", playlist | {"url": PLAYLIST})
    site["dumps"][f"{ROOT}/playlists"] = page
    (row,) = paste(f"{ROOT}/playlists", group_by_uploader=True)
    assert os.path.basename(row.output_dir) == "Paper Lantern"
    assert "%(uploader,channel,Unknown)s/" in _template(row)


def test_lists_get_longer_to_answer_than_single_videos(paste, site):
    paste(ROOT, PLAYLIST, VIDEO)
    assert site["timeouts"][ROOT] == site["timeouts"][PLAYLIST] > site["timeouts"][VIDEO]


def test_no_database_connection_is_held_while_a_link_is_read(paste, site):
    paste(ROOT)
    assert site["connections"] == [0]
