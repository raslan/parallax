import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app
from app.models.auth import AuthSession, User
from app.services import auth as auth_svc

TEST_DB_URL = f"sqlite:///./test_images{os.environ.get('PYTEST_XDIST_WORKER', '')}.db"


@pytest.fixture(scope="session")
def engine():
    e = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
    Base.metadata.drop_all(bind=e)
    Base.metadata.create_all(bind=e)
    yield e
    Base.metadata.drop_all(bind=e)


@pytest.fixture
def db(engine):
    connection = engine.connect()
    transaction = connection.begin()
    Session = sessionmaker(bind=connection)
    session = Session()
    yield session
    session.close()
    transaction.rollback()
    connection.close()


TEST_USERNAME = "tester"
TEST_PASSWORD = "test-password-123"
_TEST_HASH = auth_svc.hash_password(TEST_PASSWORD)


@pytest.fixture(autouse=True)
def _fresh_login_throttle():
    auth_svc.THROTTLE.reset()
    yield
    auth_svc.THROTTLE.reset()


@pytest.fixture(autouse=True)
def _empty_subf2m_page_cache():
    from app.services import subf2m_provider

    subf2m_provider._page_cache.clear()
    yield
    subf2m_provider._page_cache.clear()


@pytest.fixture(autouse=True)
def _private_subtitle_download_cache(tmp_path_factory, monkeypatch):
    from app.services import subtitle_downloads

    monkeypatch.setattr(
        subtitle_downloads, "DOWNLOADS_DIR", str(tmp_path_factory.mktemp("subtitle-downloads"))
    )


@pytest.fixture
def anon_client(engine, monkeypatch):
    Session = sessionmaker(bind=engine)

    monkeypatch.setattr("app.services.subtitle_sync.ensure_alass", lambda: None)
    monkeypatch.setattr("app.services.gallery_dl.install_gallerydl", lambda: None)
    monkeypatch.setattr("app.services.gallery_dl.ensure_deno", lambda: None)
    monkeypatch.setattr("app.services.length_backfill.start", lambda: None)
    monkeypatch.setattr("app.compat.at_start", lambda: None)
    monkeypatch.setattr("app.compat.for_new_folder", lambda *a: None)
    monkeypatch.setattr("app.auth.SessionLocal", Session)
    monkeypatch.delenv("PARALLAX_AUTH", raising=False)

    def override_get_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    cleanup = Session()
    try:
        cleanup.query(AuthSession).delete()
        cleanup.query(User).delete()
        cleanup.commit()
    finally:
        cleanup.close()


@pytest.fixture
def client(anon_client, engine):
    Session = sessionmaker(bind=engine)
    s = Session()
    try:
        s.add(User(id=1, username=TEST_USERNAME, password_hash=_TEST_HASH))
        s.commit()
        token = auth_svc.create_session(s)
    finally:
        s.close()
    anon_client.cookies.set("parallax_session", token)
    return anon_client


@pytest.fixture
def obs_db(tmp_path):
    from app.observatory_db import init_observatory_db
    from app.services.sqlite_common import make_sqlite_engine

    e = make_sqlite_engine(str(tmp_path / "observatory.db"))
    init_observatory_db(e)
    session = sessionmaker(bind=e)()
    yield session
    session.close()
    e.dispose()


@pytest.fixture
def probes(monkeypatch):
    from app.services import scanner

    table: dict[str, dict] = {}
    monkeypatch.setattr(scanner, "probe_file", lambda p: table.get(p, {}))
    return table


@pytest.fixture
def audio_probes(monkeypatch):
    from app.services import audio_scanner

    table: dict[str, dict] = {}
    monkeypatch.setattr(audio_scanner, "probe_audio", lambda p: table.get(p, {}))
    return table


@pytest.fixture
def lib_env(client, engine, tmp_path, monkeypatch):
    from types import SimpleNamespace

    from app.models.audio_file import AudioFile
    from app.models.audio_library import AudioLibrary
    from app.models.file import File
    from app.models.image import ImageDetection, ImageFile
    from app.models.image_library import ImageLibrary
    from app.models.job import Job, JobLog
    from app.models.library import Library
    from app.models.library_folder import LibraryFolder
    from app.models.original import Backup
    from app.models.schedule import Schedule
    from app.services import scanner

    events, removals, enqueued = [], [], []

    def watch(library_id, path, kind="video"):
        events.append(("watch", kind, library_id))

    def unwatch(library_id, kind="video"):
        events.append(("unwatch", kind, library_id))

    async def fake_enqueue(job_id, fn, *args):
        enqueued.append((job_id, fn.__name__, args))

    monkeypatch.setattr("app.services.fs_watcher.watch_library", watch)
    monkeypatch.setattr("app.services.fs_watcher.unwatch_library", unwatch)
    monkeypatch.setattr("app.services.stats.record_removal", lambda *a: removals.append(a))
    monkeypatch.setattr("app.queue.enqueue", fake_enqueue)
    monkeypatch.setattr("app.api.libraries.enqueue", fake_enqueue)
    thumbs = tmp_path / "thumbs"
    thumbs.mkdir()
    monkeypatch.setattr(scanner, "THUMBNAILS_DIR", str(thumbs))
    monkeypatch.setattr("app.api.image_libraries.DATA_DIR", str(tmp_path))

    Session = sessionmaker(bind=engine)

    def wipe():
        s = Session()
        try:
            for model in (
                ImageDetection,
                ImageFile,
                ImageLibrary,
                AudioFile,
                AudioLibrary,
                Schedule,
                JobLog,
                Job,
                File,
                Library,
                LibraryFolder,
                Backup,
            ):
                s.query(model).delete()
            s.commit()
        finally:
            s.close()

    wipe()
    yield SimpleNamespace(
        client=client,
        Session=Session,
        events=events,
        removals=removals,
        enqueued=enqueued,
        root=tmp_path,
        thumbs=thumbs,
    )
    wipe()


@pytest.fixture
def fs_db(tmp_path, monkeypatch):
    from sqlalchemy import event

    import app.database
    from app.services import audio_scanner, image_scanner, scanner

    engine = create_engine(
        f"sqlite:///{tmp_path / 'fs.db'}", connect_args={"check_same_thread": False}
    )

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine)
    for mod in (app.database, scanner, audio_scanner, image_scanner):
        monkeypatch.setattr(mod, "SessionLocal", factory)
    thumbs = tmp_path / "thumbs"
    thumbs.mkdir()
    monkeypatch.setattr(scanner, "THUMBNAILS_DIR", str(thumbs))
    yield factory
    engine.dispose()
