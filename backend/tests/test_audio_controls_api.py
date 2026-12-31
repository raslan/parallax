import inspect
import os
import subprocess
import time

import pytest
from sqlalchemy.orm import Session

from app.models.settings import Setting
from app.services import organize_files, organize_scan
from app.services.audio_tracks import TrackChange, apply_change
from tests.media_fakes import audio_stream, video_probe

AC = "/api/audio-controls"


@pytest.fixture(autouse=True)
def _clean(engine):
    from app.api import audio_controls

    def reset():
        with Session(engine) as s:
            keys = ("organize_root", "audio_controls_root")
            s.query(Setting).filter(Setting.key.in_(keys)).delete()
            s.commit()
        audio_controls._scan.invalidate()
        organize_scan.invalidate()
        organize_files.clear_details_cache()

    reset()
    yield
    reset()


def _put_root(client, path, base=AC):
    assert client.put(f"{base}/root", json={"path": str(path)}).status_code == 200


def _scan(client, base=AC):
    assert client.post(f"{base}/scan").status_code == 200
    for _ in range(200):
        state = client.get(f"{base}/scan").json()
        if state["status"] != "running":
            return state
        time.sleep(0.05)
    raise AssertionError("scan did not finish")


def test_routes_run_off_the_event_loop():
    from app.api.audio_controls import router

    assert [r.path for r in router.routes if inspect.iscoroutinefunction(r.endpoint)] == []


def test_root_is_separate_from_organize(client, tmp_path):
    mine, theirs = tmp_path / "mine", tmp_path / "theirs"
    mine.mkdir()
    theirs.mkdir()
    assert client.get(f"{AC}/root").json() == {"root": None}
    _put_root(client, mine)
    assert client.get("/api/organize/root").json() == {"root": None}
    _put_root(client, theirs, "/api/organize")
    assert client.get(f"{AC}/root").json() == {"root": str(mine.resolve())}
    assert client.get("/api/organize/root").json() == {"root": str(theirs.resolve())}


def test_unset_root_is_409(client, tmp_path):
    r = client.get(f"{AC}/files", params={"path": str(tmp_path)})
    assert r.status_code == 409 and r.json()["detail"] == "No folder selected"
    assert client.post(f"{AC}/scan").status_code == 409


def test_files_lists_videos_only(client, tmp_path):
    for name in ("b.mkv", "a.mp4", "s.mp3", "p.jpg", "n.txt", ".h.mp4"):
        (tmp_path / name).write_bytes(b"x")
    _put_root(client, tmp_path)
    r = client.get(f"{AC}/files", params={"path": str(tmp_path)})
    assert r.status_code == 200
    assert [(f["name"], f["kind"]) for f in r.json()] == [("a.mp4", "video"), ("b.mkv", "video")]


def test_details_carry_audio_tracks(client, tmp_path, probes):
    named = audio_stream(2, language="eng")
    named["tags"]["name"] = "Commentary"
    titled = audio_stream(3, "ac3", channels=6, bit_rate=640_000)
    titled["tags"] = {"title": "Main", "name": "Ignored"}
    v, silent, song = (str(tmp_path / n) for n in ("v.mp4", "silent.mp4", "s.mp3"))
    for p in (v, silent, song):
        (tmp_path / os.path.basename(p)).write_bytes(b"x")
    probes[v] = video_probe(
        extra_streams=[audio_stream(1, language="jpn", default=True), named, titled]
    )
    probes[silent] = video_probe()
    _put_root(client, tmp_path)

    r = client.post(f"{AC}/details", json={"paths": [v, silent]})
    assert r.status_code == 200
    details = r.json()["details"]
    assert details[v]["audio_tracks"][0] == {
        "index": 1,
        "codec": "aac",
        "language": "jpn",
        "title": None,
        "default": True,
        "channels": 2,
        "layout": "stereo",
        "sample_rate": 48000,
        "bitrate": None,
    }
    assert [t["title"] for t in details[v]["audio_tracks"]] == [None, "Commentary", "Main"]
    assert details[silent]["audio_tracks"] == []


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mp4", "mov", "mkv"])
def test_details_read_a_real_files_track_title(client, tmp_path, ext):
    path = tmp_path / f"v.{ext}"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=64x64:d=1"]
        + ["-f", "lavfi", "-i", "sine=d=1", "-metadata:s:a:0", "title=Commentary"]
        + ["-c:v", "mpeg4", "-c:a", "aac", str(path)],
        check=True,
    )
    _put_root(client, tmp_path)
    r = client.post(f"{AC}/details", json={"paths": [str(path)]})
    assert [t["title"] for t in r.json()["details"][str(path)]["audio_tracks"]] == ["Commentary"]


@pytest.mark.media
def test_details_name_each_language_one_way(client, tmp_path):
    def video(name, *tags):
        args = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=64x64:d=1"]
        args += [a for _ in tags for a in ("-f", "lavfi", "-i", "sine=d=1")]
        args += [a for n in range(len(tags) + 1) for a in ("-map", str(n))]
        for n, tag in enumerate(tags):
            args += [f"-metadata:s:a:{n}", f"language={tag}"] if tag else []
        subprocess.run([*args, "-c:v", "mpeg4", "-c:a", "aac", str(tmp_path / name)], check=True)
        return str(tmp_path / name)

    german, untagged = video("a.mkv", "deu", "eng"), video("b.mkv", None, "eng")
    swedish = video("c.mov", "sve")
    _put_root(client, tmp_path)

    def languages(base, *paths):
        details = client.post(f"{base}/details", json={"paths": list(paths)}).json()["details"]
        return [[t["language"] for t in details[p]["audio_tracks"]] for p in paths]

    assert languages(AC, german, untagged, swedish) == [["ger", "eng"], [None, "eng"], ["swe"]]
    _put_root(client, tmp_path, "/api/organize")
    assert languages("/api/organize", german) == [["deu", "eng"]]

    # What the page sends back for both files: the details it read, and the tag it chose.
    apply = {"job_id": 0, "progress": lambda f: None, "note": lambda level, message: None}
    expect = (("ger", None), ("eng", None))
    apply_change(german, TrackChange(expect=expect, default=1), **apply)
    expect = ((None, None), ("eng", None))
    apply_change(untagged, TrackChange(expect=expect, languages={0: "ger"}), **apply)
    assert languages(AC, german, untagged) == [["eng", "ger"], ["ger", "eng"]]


def test_details_reprobe_a_file_replaced_with_the_same_size_and_mtime(client, tmp_path, probes):
    path = tmp_path / "v.mkv"
    path.write_bytes(b"x")
    _put_root(client, tmp_path)
    body = {"paths": [str(path)]}

    def languages():
        tracks = client.post(f"{AC}/details", json=body).json()["details"][str(path)]
        return [t["language"] for t in tracks["audio_tracks"]]

    probes[str(path)] = video_probe(extra_streams=[audio_stream(1, language="jpn")])
    assert languages() == ["jpn"]
    before = path.stat()
    time.sleep(0.05)
    (tmp_path / "new").write_bytes(b"y")
    os.utime(tmp_path / "new", ns=(before.st_atime_ns, before.st_mtime_ns))
    os.replace(tmp_path / "new", path)
    probes[str(path)] = video_probe(extra_streams=[audio_stream(1, language="eng")])
    assert languages() == ["eng"]


def test_details_cap(client, tmp_path):
    _put_root(client, tmp_path)
    paths = [str(tmp_path / f"{i}.mp4") for i in range(51)]
    assert client.post(f"{AC}/details", json={"paths": paths}).status_code == 400


def _outside_calls():
    def get(route):
        return lambda c, p: c.get(f"{AC}/{route}", params={"path": p})

    return {
        "folder": get("folder"),
        "files": get("files"),
        "thumbnail": get("thumbnail"),
        "file": get("file"),
        "prepare-status": get("stream/prepare-status"),
        "details": lambda c, p: c.post(f"{AC}/details", json={"paths": [p]}),
        "prepare": lambda c, p: c.post(f"{AC}/stream/prepare", json={"path": p}),
        "sample": lambda c, p: c.get(f"{AC}/sample", params={"path": p, "track": 0}),
    }


@pytest.mark.parametrize("route", list(_outside_calls()))
def test_every_route_refuses_a_path_outside_the_root(client, tmp_path, route):
    root = tmp_path / "root"
    root.mkdir()
    (tmp_path / "out.mp4").write_bytes(b"x")
    (root / "link.mp4").symlink_to(tmp_path / "out.mp4")
    _put_root(client, root)
    target = tmp_path if route in ("folder", "files") else tmp_path / "out.mp4"
    escapes = [str(target), f"{root}/../{target.relative_to(tmp_path)}"]
    if route not in ("folder", "files"):
        escapes.append(str(root / "link.mp4"))
    for path in escapes:
        assert _outside_calls()[route](client, path).status_code == 403, path


def test_file_and_stream_refuse_what_they_cannot_serve(client, tmp_path):
    (tmp_path / "n.txt").write_bytes(b"x")
    (tmp_path / "s.mp3").write_bytes(b"x")
    (tmp_path / "v.mp4").write_bytes(b"0123456789")
    _put_root(client, tmp_path)
    assert client.get(f"{AC}/file", params={"path": str(tmp_path / "n.txt")}).status_code == 415
    r = client.get(
        f"{AC}/file", params={"path": str(tmp_path / "v.mp4")}, headers={"Range": "bytes=2-4"}
    )
    assert r.status_code == 206 and r.content == b"234"
    assert r.headers["x-content-type-options"] == "nosniff"
    body = {"path": str(tmp_path / "s.mp3")}
    assert client.post(f"{AC}/stream/prepare", json=body).status_code == 415
    assert client.get(f"{AC}/thumbnail", params=body).status_code == 404
    assert client.get(f"{AC}/sample", params={**body, "track": 0}).status_code == 415


def test_stream_routes_answer_like_the_shared_cache(client, tmp_path, monkeypatch):
    from app.services import stream_cache

    state = {"needed": True, "status": "running"}
    monkeypatch.setattr(stream_cache, "start_prepare", lambda p, hev1: {**state, "path": p})
    monkeypatch.setattr(stream_cache, "needs_prepare", lambda p, hev1: {**state, "path": p})
    (tmp_path / "v.mp4").write_bytes(b"x")
    _put_root(client, tmp_path)
    path = str(tmp_path / "v.mp4")
    real = os.path.realpath(path)
    assert client.post(f"{AC}/stream/prepare", json={"path": path}).json() == {
        **state,
        "path": real,
    }
    r = client.get(f"{AC}/stream/prepare-status", params={"path": path})
    assert r.json() == {**state, "path": real}


def test_two_scans_do_not_disturb_each_other(client, tmp_path):
    mine, theirs = tmp_path / "mine", tmp_path / "theirs"
    (mine / "m").mkdir(parents=True)
    (theirs / "t").mkdir(parents=True)
    (mine / "m" / "a.mkv").write_bytes(b"xyz")
    (theirs / "t" / "b.jpg").write_bytes(b"x")
    _put_root(client, mine)
    _put_root(client, theirs, "/api/organize")
    assert _scan(client)["root"] == str(mine.resolve())
    assert client.get("/api/organize/scan").json()["status"] == "idle"
    assert _scan(client, "/api/organize")["root"] == str(theirs.resolve())

    def folder(base, root):
        r = client.get(f"{base}/folder", params={"path": str(root.resolve())})
        assert r.status_code == 200
        return [s["name"] for s in r.json()["subfolders"]], r.json()["total"]["videos"]

    assert folder(AC, mine) == (["m"], 1)
    assert folder("/api/organize", theirs) == (["t"], 0)

    _put_root(client, mine)
    assert client.get(f"{AC}/scan").json()["status"] == "idle"
    assert folder("/api/organize", theirs) == (["t"], 0)


def test_folder_409_while_scanning_and_404_uncached(client, tmp_path):
    from app.api import audio_controls

    _put_root(client, tmp_path)
    params = {"path": str(tmp_path.resolve())}
    assert client.get(f"{AC}/folder", params=params).status_code == 404
    audio_controls._scan._state["status"] = "running"
    r = client.get(f"{AC}/folder", params=params)
    assert r.status_code == 409 and r.json()["detail"] == "scanning"


def test_opening_again_scans_again_and_serves_the_last_scan_meanwhile(client, tmp_path):
    from app.api import audio_controls

    params = {"path": str(tmp_path.resolve())}
    _put_root(client, tmp_path)
    _scan(client)
    (tmp_path / "new").mkdir()
    _scan(client)
    folder = client.get(f"{AC}/folder", params=params).json()
    assert [s["name"] for s in folder["subfolders"]] == ["new"]
    audio_controls._scan._state.update(status="running", refreshing=True)
    assert client.get(f"{AC}/folder", params=params).status_code == 200
