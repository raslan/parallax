import hashlib
import io
import tarfile

import pytest

from app.services import node_runtime

NAME = "node-v26.1.0-linux-x64.tar.xz"
# Bound at import: conftest stubs the module's own name so no other test reaches nodejs.org.
try_install = node_runtime.try_install


def _archive(body: bytes = b"#!/bin/sh\necho v26.1.0\n") -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:xz") as tar:
        info = tarfile.TarInfo("node-v26.1.0-linux-x64/bin/node")
        info.size = len(body)
        tar.addfile(info, io.BytesIO(body))
    return buf.getvalue()


@pytest.fixture
def release(monkeypatch, tmp_path):
    """A fake nodejs.org: returns the list of URLs fetched."""
    data = _archive()
    served = {
        "SHASUMS256.txt": f"{hashlib.sha256(data).hexdigest()}  {NAME}\n".encode(),
        NAME: data,
    }
    seen: list[str] = []

    def urlopen(url, timeout):
        seen.append(url.rsplit("/", 1)[1])
        return io.BytesIO(served[seen[-1]])

    monkeypatch.setattr(node_runtime, "NODE_BIN", str(tmp_path / "node"))
    monkeypatch.setattr(node_runtime.platform, "machine", lambda: "x86_64")
    monkeypatch.setattr(node_runtime.urllib.request, "urlopen", urlopen)
    return served, seen


def test_latest_release_picks_this_cpu():
    shasums = "aaa  node-v26.1.0-linux-arm64.tar.xz\nbbb  node-v26.1.0-linux-x64.tar.xz\n"
    assert node_runtime.latest_release(shasums, "x86_64")[2] == "bbb"
    assert node_runtime.latest_release(shasums, "aarch64")[2] == "aaa"
    with pytest.raises(RuntimeError):
        node_runtime.latest_release(shasums, "riscv64")


def test_update_installs_then_skips_when_current(release, tmp_path):
    _, seen = release
    node_runtime.update_node()
    node_runtime.update_node()
    assert seen == ["SHASUMS256.txt", NAME, "SHASUMS256.txt"]
    assert [p.name for p in tmp_path.iterdir()] == ["node"]


def test_bad_checksum_keeps_the_old_copy(release, tmp_path):
    served, _ = release
    (tmp_path / "node").write_text("old")
    served[NAME] = _archive(b"tampered")
    assert "checksum" in try_install(node_runtime.update_node)
    assert (tmp_path / "node").read_text() == "old"
    assert [p.name for p in tmp_path.iterdir()] == ["node"]


def test_ensure_leaves_an_installed_copy_alone(release, tmp_path):
    _, seen = release
    node_runtime.update_node()
    seen.clear()
    node_runtime.ensure_node()
    assert seen == []


def test_js_runtime_args_skips_releases_without_the_option():
    assert node_runtime.js_runtime_args("2025.09.26") == []
    assert node_runtime.js_runtime_args("2026.12.06")[0] == "--js-runtimes"
    assert node_runtime.js_runtime_args(None)[1].startswith("node:")
