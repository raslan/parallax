import os
import shutil
import subprocess
from multiprocessing.process import BaseProcess

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app
from app.models.auth import AuthSession, User
from app.services import auth as auth_svc

_MEDIA_TOOLS = {"ffmpeg", "ffprobe", "exiftool", "mkvmerge", "mkvextract", "mkvpropedit"}
_STARTS_THE_APP = {"client", "anon_client"}
_started: list[tuple[str, str]] = []  # (program, the label that allows it), this test


def pytest_collection_modifyitems(items):
    for item in items:
        if _STARTS_THE_APP & set(item.fixturenames):
            item.add_marker(pytest.mark.heavy)


@pytest.hookimpl(tryfirst=True)
def pytest_runtest_setup():
    _started.clear()  # what loading Python modules started belongs to no test


_popen, _start = subprocess.Popen.__init__, BaseProcess.start


def _watched_popen(self, args, *rest, **kwargs):
    first = args if isinstance(args, str) else next(iter(args), "")
    program = os.path.basename((str(first).split() or [""])[0])
    _started.append((program, "media" if program in _MEDIA_TOOLS else "heavy"))
    return _popen(self, args, *rest, **kwargs)


def _watched_start(self):
    _started.append(("a worker process", "heavy"))
    return _start(self)


subprocess.Popen.__init__ = _watched_popen
BaseProcess.start = _watched_start


@pytest.fixture(autouse=True)
def _only_labelled_tests_start_programs(request):
    """A test without a label belongs to the fast suite, which starts nothing."""
    yield
    started = _started.copy()
    _started.clear()
    labels = {mark.name for mark in request.node.iter_markers()}
    allowed = {"media", "heavy"} if "media" in labels else labels & {"heavy"}
    wrong = {f"{p} needs @pytest.mark.{label}" for p, label in started if label not in allowed}
    assert not wrong, f"{', '.join(sorted(wrong))} (docs: backend/CLAUDE.md, Testing)"


TEST_DB_URL = f"sqlite:///{os.path.join(os.environ.get('DATA_DIR', '.'), 'test_images.db')}"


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
# The real cost is slow on purpose; test_auth_service.py checks it.
_REAL_SCRYPT_N = auth_svc._SCRYPT_N
auth_svc._SCRYPT_N = 2**4
_TEST_HASH = auth_svc.hash_password(TEST_PASSWORD)


@pytest.fixture
def real_password_cost(monkeypatch):
    monkeypatch.setattr(auth_svc, "_SCRYPT_N", _REAL_SCRYPT_N)


@pytest.fixture(autouse=True)
def _fresh_login_throttle():
    auth_svc.THROTTLE.reset()
    yield
    auth_svc.THROTTLE.reset()


@pytest.fixture(autouse=True)
def _no_files_in_jobs():
    from app.services import job_files

    job_files.reset()
    yield
    job_files.reset()


@pytest.fixture(autouse=True)
def _empty_subf2m_page_cache():
    from app.services import subf2m_provider

    subf2m_provider._page_cache.clear()
    yield
    subf2m_provider._page_cache.clear()


@pytest.fixture(autouse=True)
def _software_only_hardware(monkeypatch):
    """No test may touch a GPU, and none may depend on the machine it runs on.

    The encoder pick, the GPU list and the Vulkan probe are process caches filled from the host
    (`ffmpeg -encoders` plus a test encode, `nvidia-smi`, a Vulkan subprocess), so they are
    pre-seeded with the software answer. A test of the probing itself resets the cache and fakes
    the subprocess calls.
    """
    from app.services import encoder, gpu_pool, upscale_runtime

    monkeypatch.setattr(
        encoder, "_encoders", {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}
    )
    monkeypatch.setattr(gpu_pool, "_gpus", [])
    monkeypatch.setattr(upscale_runtime, "_probe_done", True)
    monkeypatch.setattr(upscale_runtime, "_probe_index", None)


@pytest.fixture(autouse=True)
def _no_node_download(monkeypatch):
    monkeypatch.setattr("app.services.node_runtime.try_install", lambda *a: None)


@pytest.fixture(autouse=True)
def _private_subtitle_download_cache(tmp_path_factory, monkeypatch):
    from app.services import subtitle_downloads

    monkeypatch.setattr(
        subtitle_downloads, "DOWNLOADS_DIR", str(tmp_path_factory.mktemp("subtitle-downloads"))
    )


@pytest.fixture
def anon_client(engine, monkeypatch):
    Session = sessionmaker(bind=engine)

    async def _no_updates():
        pass

    monkeypatch.setattr("app.services.tool_updates.run", _no_updates)
    monkeypatch.setattr("app.services.length_backfill.start", lambda: None)
    monkeypatch.setattr("app.services.observatory_data.start_fingerprinting", lambda: None)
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
    monkeypatch.setattr("app.services.thumbs.ROOT", str(thumbs))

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


@pytest.fixture(scope="session", autouse=True)
def _the_apps_own_database():
    """Code that opens its own session must not need another test to have started the app first."""
    from app.database import engine as own

    Base.metadata.create_all(bind=own)


@pytest.fixture(scope="session")
def _empty_db(tmp_path_factory):
    path = tmp_path_factory.mktemp("empty-db") / "fs.db"
    e = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(bind=e)
    e.dispose()
    return path


@pytest.fixture
def fs_db(tmp_path, monkeypatch, _empty_db):
    from sqlalchemy import event

    import app.database
    from app.services import audio_scanner, image_scanner, observatory_data, scanner, thumb_warm

    shutil.copyfile(_empty_db, tmp_path / "fs.db")
    engine = create_engine(
        f"sqlite:///{tmp_path / 'fs.db'}", connect_args={"check_same_thread": False}
    )

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    factory = sessionmaker(bind=engine)
    for mod in (app.database, scanner, audio_scanner, image_scanner, thumb_warm, observatory_data):
        monkeypatch.setattr(mod, "SessionLocal", factory)
    thumbs = tmp_path / "thumbs"
    thumbs.mkdir()
    monkeypatch.setattr("app.services.thumbs.ROOT", str(thumbs))
    yield factory
    engine.dispose()
