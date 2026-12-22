"""`POST /observatory/favorites/match`: which of some absolute paths are starred."""

import pytest
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.observatory_db import get_obs_db
from app.services import observatory_data as data
from tests.obs_helpers import add_folder

URL = "/api/observatory/favorites/match"


@pytest.fixture
def env(lib_env, obs_db, tmp_path):
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        with Session() as s:
            yield s

    app.dependency_overrides[get_obs_db] = override
    root = str(tmp_path / "lib")
    folder_id = add_folder(lib_env.Session, root)
    data.set_favorite(obs_db, folder_id, "a/x.jpg", True)
    yield lib_env.client, root
    app.dependency_overrides.pop(get_obs_db, None)


def test_match_returns_only_starred(env):
    client, root = env
    paths = [f"{root}/a/y.jpg", f"{root}/a/x.jpg"]

    res = client.post(URL, json={"paths": paths})

    assert res.status_code == 200
    assert res.json() == {"favorites": [f"{root}/a/x.jpg"]}


def test_match_ignores_paths_outside_libraries(env):
    client, root = env
    paths = ["/elsewhere/a/x.jpg", f"{root}-other/a/x.jpg", f"{root}/../a/x.jpg", "a/x.jpg", ""]

    res = client.post(URL, json={"paths": paths})

    assert res.json() == {"favorites": []}


def test_match_needs_signing_in(anon_client):
    assert anon_client.post(URL, json={"paths": []}).status_code == 401
