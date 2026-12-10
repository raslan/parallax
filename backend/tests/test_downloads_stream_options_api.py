import json

import pytest
from sqlalchemy.orm import Session

import app.api.downloads as mod
from app.models.download import Download, DownloadStatus


@pytest.fixture(autouse=True)
def _clean_downloads(engine):
    with Session(engine) as s:
        s.query(Download).delete()
        s.commit()
    return


@pytest.fixture
def probe_calls(monkeypatch):
    calls: list[str] = []

    def fake_probe(url):
        calls.append(url)
        return

    async def _noop(*a, **k):
        return None

    monkeypatch.setattr(mod, "fetch_playlist_info", fake_probe)
    monkeypatch.setattr(mod, "run_download", _noop)
    return calls


def _options(engine, download_id):
    with Session(engine) as s:
        return json.loads(s.get(Download, download_id).options)


def test_option_defaults_to_off_and_the_playlist_probe_runs(client, engine, probe_calls):
    r = client.post("/api/downloads", json={"urls": ["https://site.example/v/master.m3u8"]})
    assert r.status_code == 200
    assert _options(engine, r.json()["ids"][0])["unmask_segments"] is False
    assert probe_calls == ["https://site.example/v/master.m3u8"]


def test_the_option_is_saved_and_skips_the_playlist_probe(client, engine, probe_calls):
    r = client.post(
        "/api/downloads",
        json={"urls": ["https://site.example/v/master.m3u8"], "unmask_segments": True},
    )
    assert r.status_code == 200
    assert probe_calls == []
    assert _options(engine, r.json()["ids"][0])["unmask_segments"] is True


def test_retry_keeps_the_option(client, engine, probe_calls):
    first = client.post(
        "/api/downloads",
        json={"urls": ["https://site.example/v/master.m3u8"], "unmask_segments": True},
    ).json()["ids"][0]
    with Session(engine) as s:
        s.get(Download, first).status = DownloadStatus.FAILED
        s.commit()
    r = client.post(f"/api/downloads/{first}/retry")
    assert r.status_code == 200
    assert _options(engine, r.json()["id"])["unmask_segments"] is True


def test_embed_options_default_on_and_can_be_turned_off(client, engine, probe_calls):
    first = client.post("/api/downloads", json={"urls": ["https://site.example/v/a.mp4"]})
    options = _options(engine, first.json()["ids"][0])
    assert options["embed_metadata"] is True and options["embed_chapters"] is True
    second = client.post(
        "/api/downloads",
        json={
            "urls": ["https://site.example/v/b.mp4"],
            "embed_metadata": False,
            "embed_chapters": False,
        },
    )
    options = _options(engine, second.json()["ids"][0])
    assert options["embed_metadata"] is False and options["embed_chapters"] is False


@pytest.mark.parametrize("url", ["file:///etc/hostname", "ftp://site.example/a.jpg", "data:,x"])
def test_thumbnail_only_fetches_web_addresses(client, engine, probe_calls, monkeypatch, url):
    # The thumbnail address comes from the downloaded page's metadata, so a `file:` one must never
    # be opened and sent back to the browser.
    download_id = client.post("/api/downloads", json={"urls": ["https://site.example/v/a.mp4"]})
    download_id = download_id.json()["ids"][0]
    with Session(engine) as s:
        s.get(Download, download_id).thumbnail_url = url
        s.commit()

    def _fail(*a, **k):
        raise AssertionError("urlopen must not be called")

    monkeypatch.setattr(mod.urllib.request, "urlopen", _fail)
    assert client.get(f"/api/downloads/{download_id}/thumbnail").status_code == 404
