import asyncio
import json
import os
import subprocess
import threading

import pytest
from faster_whisper.tokenizer import _LANGUAGE_CODES
from sqlalchemy.orm import Session

from app.main import app
from app.models.job import Job, JobType
from app.models.settings import Setting
from app.services import _language_impl, audio_sample, language_detect
from app.services import translate_packs as tp

AC = "/api/audio-controls"
LM = "/api/language-model"
_RATE = 16000


def _media(path, seconds, *sources):
    """A video of `seconds` with one audio track per lavfi source."""
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=s=64x64:r=1:d={seconds}"]
    for source in sources:
        args += ["-f", "lavfi", "-t", str(seconds), "-i", source]
    args += [a for n in range(len(sources) + 1) for a in ("-map", str(n))]
    subprocess.run([*args, "-c:v", "mpeg4", "-c:a", "aac", str(path)], check=True)
    return str(path)


_TONE = "sine=frequency=440:sample_rate=48000"


@pytest.fixture(autouse=True)
def _clean(engine, tmp_path, monkeypatch):
    monkeypatch.setattr(tp, "PACKS_DIR", str(tmp_path / "packs"))

    def wipe():
        with Session(engine) as s:
            s.query(Setting).filter(Setting.key == "audio_controls_root").delete()
            s.query(Job).filter(Job.type == JobType.PACK_DOWNLOAD).delete()
            s.commit()

    wipe()
    yield
    wipe()


@pytest.fixture
def installed():
    model = tp.language_model()
    os.makedirs(tp.pack_dir(model))
    for f in model["files"]:
        path = os.path.join(tp.pack_dir(model), f["name"])
        with open(path, "wb") as out:
            out.truncate(f["size"])


@pytest.fixture
def root(client, tmp_path):
    folder = tmp_path / "media"
    folder.mkdir()
    assert client.put(f"{AC}/root", json={"path": str(folder)}).status_code == 200
    return folder


class Worker:
    """Stands in for the model process: answers in turn and keeps what it was handed."""

    def __init__(self):
        self.answers: list[tuple[str | None, float]] = []
        self.heard: list[bytes] = []

    def submit(self, fn, model_dir, audio):
        assert fn is _language_impl.detect
        assert model_dir == tp.pack_dir(tp.language_model())
        self.heard.append(audio)
        return self.answers.pop(0) if self.answers else ("ja", 0.97)


@pytest.fixture
def worker(monkeypatch):
    fake = Worker()
    monkeypatch.setattr(language_detect._pool, "submit", fake.submit)
    return fake


def _detect(client, *items):
    return client.post(f"{AC}/detect", json={"items": [{"path": p, "track": t} for p, t in items]})


def _seconds(audio: bytes) -> float:
    return len(audio) / 4 / _RATE


def test_the_model_is_not_a_speech_model_or_a_language_pack(client):
    for route in ("/api/speech-models", "/api/subtitle-packs"):
        assert "whisper-tiny" not in [row["lang"] for row in client.get(route).json()]
    for route in ("/api/speech-models", "/api/subtitle-packs"):
        assert client.post(f"{route}/whisper-tiny/install").status_code == 404
        assert client.delete(f"{route}/whisper-tiny").status_code == 404
    refused = client.patch("/api/settings", json={"speech_model": "whisper-tiny"})
    assert refused.status_code == 400 and "Unknown speech model" in refused.json()["detail"]


def test_translate_refuses_the_model_as_a_language(client, tmp_path, installed):
    video = tmp_path / "v.mkv"
    video.write_bytes(b"x")
    body = {"file_paths": [str(video)], "language": "whisper-tiny"}
    response = client.post("/api/subtitles/translate", json=body)
    assert response.status_code == 422 and "No language pack" in response.json()["detail"]


def test_the_registry_entry_is_pinned_and_credited():
    model = tp.get_pack("whisper-tiny")
    assert model == tp.language_model()
    assert model["kind"] == "language-detect" and model["dir"] == "whisper/tiny"
    assert model["base_url"].endswith(f"faster-whisper-tiny/resolve/{model['revision']}")
    assert len(model["revision"]) == 40
    assert {f["name"] for f in model["files"]} == {
        "model.bin", "config.json", "tokenizer.json", "vocabulary.txt"
    }  # fmt: skip
    assert all(f["size"] > 0 and len(f["sha256"]) == 64 for f in model["files"])
    credits = json.loads(open("app/assets/credits.json", encoding="utf-8").read())
    entry = next(e for e in credits["entries"] if e["id"] == model["credit_id"])
    assert "Detect language" in entry["description"]


def test_the_model_installs_and_removes_from_its_own_routes(client, monkeypatch):
    calls = []

    async def fake(job_id, fn, *args):
        calls.append((fn.__name__, args))

    monkeypatch.setattr("app.api.subtitle_packs.enqueue", fake)
    before = client.get(LM).json()
    assert before["lang"] == "whisper-tiny" and not before["installed"]
    assert 75_000_000 < before["size_bytes"] < 80_000_000
    job = client.post(f"{LM}/install").json()["job_id"]
    assert calls == [("run_pack_install_job", (job, "whisper-tiny"))]
    assert client.get(LM).json()["installing_job_id"] == job
    assert client.post(f"{LM}/install").status_code == 409
    assert client.delete(LM).status_code == 409


def test_removing_the_installed_model(client, installed):
    assert client.get(LM).json()["installed"]
    assert client.post(f"{LM}/install").status_code == 409
    assert client.delete(LM).status_code == 204
    assert not client.get(LM).json()["installed"]
    assert client.delete(LM).status_code == 404


@pytest.mark.media
def test_detect_is_409_without_the_model(client, root, worker):
    path = _media(root / "v.mkv", 2, _TONE)
    response = _detect(client, (path, 0))
    assert response.status_code == 409 and "Settings → AI Models" in response.json()["detail"]
    assert not worker.heard


@pytest.mark.parametrize("count", [0, 11])
def test_detect_takes_one_to_ten_items(client, root, installed, count):
    assert _detect(client, *[(str(root / "v.mkv"), 0)] * count).status_code == 422


@pytest.mark.media
def test_detect_stays_inside_the_folder(client, root, installed, worker, tmp_path):
    outside = _media(tmp_path / "out.mkv", 2, _TONE)
    inside = _media(root / "v.mkv", 2, _TONE)
    assert _detect(client, (inside, 0), (outside, 0)).status_code == 403
    assert not worker.heard


@pytest.mark.media
def test_a_short_clip_is_sent_whole_with_its_code_as_the_page_uses_it(
    client, root, installed, worker
):
    path = _media(root / "v.mkv", 3, _TONE, _TONE)
    worker.answers = [("de", 0.91), ("zh", 0.55)]
    results = _detect(client, (path, 0), (path, 1)).json()["results"]
    assert results == [
        {"path": path, "track": 0, "language": "ger", "confidence": 0.91},
        {"path": path, "track": 1, "language": "chi", "confidence": 0.55},
    ]
    assert [_seconds(a) for a in worker.heard] == pytest.approx([3, 3], abs=0.1)


@pytest.mark.media
def test_a_long_file_sends_30_seconds_from_30_percent(tmp_path, installed, worker):
    # Sound from 45 s to 50 s only, which is 15 s to 20 s into the window of 30 s to 60 s.
    gate = "volume=volume=0:enable='not(between(t,45,50))':eval=frame"
    path = _media(tmp_path / "v.mkv", 100, f"{_TONE},{gate}")
    language_detect.detect(path, 0)
    (audio,) = worker.heard
    assert _seconds(audio) == pytest.approx(30, abs=0.1)
    samples = memoryview(audio).cast("f")
    loud = [n / _RATE for n in range(0, len(samples), 160) if abs(samples[n]) > 0.01]
    assert min(loud) == pytest.approx(15, abs=0.5) and max(loud) == pytest.approx(20, abs=0.5)


@pytest.mark.media
def test_a_track_that_cannot_be_read_names_no_language(client, root, installed, worker):
    good = _media(root / "a.mkv", 2, _TONE)
    broken = root / "b.mkv"
    broken.write_bytes(b"not a video")
    results = _detect(client, (str(broken), 0), (good, 4), (good, 0)).json()["results"]
    assert [(r["language"], r["confidence"]) for r in results] == [
        (None, 0.0),
        (None, 0.0),
        ("jpn", 0.97),
    ]


@pytest.mark.media
def test_a_model_that_cannot_run_is_an_error_not_an_unsure(client, root, installed, monkeypatch):
    def boom(*args):
        raise RuntimeError("bad model")

    monkeypatch.setattr(language_detect._pool, "submit", boom)
    response = _detect(client, (_media(root / "v.mkv", 2, _TONE), 0))
    assert response.status_code == 422 and "model could not run" in response.json()["detail"]


def test_every_language_the_model_names_has_a_code():
    codes = {w: language_detect.language_code(w) for w in _LANGUAGE_CODES}
    assert all(c and len(c) == 3 for c in codes.values()), codes
    assert [codes[w] for w in ("de", "fr", "nl", "jw", "yue", "haw")] == [
        "ger", "fre", "dut", "jav", "yue", "haw"
    ]  # fmt: skip


def test_silence_names_no_language_without_asking_the_model(monkeypatch):
    monkeypatch.setattr(
        "app.services._whisper_impl._load", lambda *a: pytest.fail("the model was asked")
    )
    assert _language_impl.detect("unused", bytes(4 * _RATE * 5)) == (None, 0.0)
    assert _language_impl.detect("unused", b"") == (None, 0.0)


def test_speech_is_named_by_the_model(monkeypatch):
    class Model:
        def detect_language(self, audio, vad_filter):
            assert len(audio) == _RATE and vad_filter
            return "ko", 0.88, []

    monkeypatch.setattr("faster_whisper.vad.get_speech_timestamps", lambda audio: [{}])
    monkeypatch.setattr("app.services._whisper_impl._load", lambda *a: Model())
    assert _language_impl.detect("dir", bytes(4 * _RATE)) == ("ko", 0.88)


@pytest.mark.media
def test_detect_is_503_while_another_holds_the_turn(client, root, installed, worker, monkeypatch):
    path = _media(root / "v.mkv", 2, _TONE)
    monkeypatch.setattr(language_detect, "_SLOTS", threading.BoundedSemaphore(1))
    monkeypatch.setattr(audio_sample, "_WAIT", 0.3)
    with language_detect._SLOTS:
        response = _detect(client, (path, 0))
    assert response.status_code == 503 and not worker.heard


@pytest.mark.media
def test_nothing_more_runs_once_the_page_has_gone(root, installed, worker):
    path = _media(root / "v.mkv", 2, _TONE)

    # Gone once the model has answered, however often a slow ffmpeg run asks before that.
    def gone():
        return bool(worker.heard)

    language_detect.detect(path, 0, gone)
    with pytest.raises(audio_sample.SampleCancelled):
        language_detect.detect(path, 0, gone)
    assert len(worker.heard) == 1


@pytest.mark.media
def test_the_route_stops_at_a_client_that_hung_up(client, root, installed, worker):
    path = _media(root / "v.mkv", 2, _TONE)
    body = json.dumps({"items": [{"path": path, "track": 0}] * 3}).encode()
    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
        "scheme": "http", "path": f"{AC}/detect", "raw_path": f"{AC}/detect".encode(),
        "query_string": b"", "root_path": "", "client": ("testclient", 1), "server": ("test", 80),
        "headers": [
            (b"host", b"test"),
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
            (b"cookie", "; ".join(f"{k}={v}" for k, v in client.cookies.items()).encode()),
        ],
    }  # fmt: skip
    messages = iter([{"type": "http.request", "body": body, "more_body": False}])
    sent = []

    async def receive():
        return next(messages, {"type": "http.disconnect"})

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    assert sent[0]["status"] == 422 and not worker.heard


@pytest.mark.media
def test_no_database_connection_is_held_while_detecting(
    client, engine, root, installed, monkeypatch
):
    path = _media(root / "v.mkv", 2, _TONE)
    held = []

    def submit(*args):
        held.append(engine.pool.checkedout())
        return "ja", 0.9

    monkeypatch.setattr(language_detect._pool, "submit", submit)
    assert _detect(client, (path, 0)).status_code == 200
    assert held == [0]
