import pytest
from sqlalchemy.orm import Session

import app.api.downloads as mod
from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowSource, ShowVideo


@pytest.fixture(autouse=True)
def _clean(engine):
    def wipe():
        with Session(engine) as s:
            s.query(Download).delete()
            s.query(ShowVideo).delete()
            s.query(ShowSource).delete()
            s.query(Show).delete()
            s.commit()

    wipe()
    yield
    wipe()


def _add(engine, status=DownloadStatus.FAILED, **kw):
    with Session(engine) as s:
        d = Download(url="u", output_dir="/x", status=status, **kw)
        s.add(d)
        s.commit()
        return d.id


def test_downloads_list_hides_show_rows(engine):
    plain = _add(engine)
    _add(engine, show_id=7)
    with Session(engine) as s:
        assert [d.id for d in mod.visible_downloads(s).all()] == [plain]


def test_clear_and_retry_leave_show_rows_alone(client, engine, monkeypatch):
    async def _noop(*a, **k):
        return None

    monkeypatch.setattr(mod, "run_download", _noop)
    plain = _add(engine)
    shown = _add(engine, show_id=7)
    assert client.post("/api/downloads/retry-failed").json()["ids"]
    with Session(engine) as s:
        assert s.get(Download, shown) is not None and s.get(Download, plain) is None
    cleared = client.post("/api/downloads/clear", json={"statuses": ["failed"]}).json()["cleared"]
    assert cleared == 0
    with Session(engine) as s:
        assert s.get(Download, shown) is not None


def test_stop_all_leaves_show_rows_alone(client, engine):
    _add(engine, status="running", show_id=3)
    assert client.post("/api/downloads/stop-all").json()["stopped"] == 0
