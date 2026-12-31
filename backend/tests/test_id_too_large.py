"""An id bigger than SQLite can hold cannot exist, so it answers 404 like any other missing id."""

import asyncio
import re

import pytest

from app.api.errors import overflow_error_handler
from app.main import app

HUGE = 99999999999999999999


def _int_id_paths() -> list[str]:
    paths = []
    for path, methods in app.openapi()["paths"].items():
        params = methods.get("get", {}).get("parameters", [])
        in_path = [p for p in params if p["in"] == "path"]
        if in_path and all(p["schema"].get("type") == "integer" for p in in_path):
            paths.append(re.sub(r"\{\w+\}", str(HUGE), path))
    return paths


def test_get_with_an_id_too_large_is_never_a_server_error(client):
    paths = _int_id_paths()
    assert len(paths) > 20
    broken = [path for path in paths if client.get(path).status_code >= 500]
    assert broken == []


def test_the_answer_is_404(client):
    r = client.get(f"/api/jobs/{HUGE}")
    assert (r.status_code, r.json()) == (404, {"detail": "Not found"})


def test_any_other_overflow_is_still_a_server_error():
    exc = OverflowError("cannot convert float infinity to integer")
    with pytest.raises(OverflowError):
        asyncio.run(overflow_error_handler(None, exc))
