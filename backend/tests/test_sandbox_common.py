import os

import pytest

from app.services.sandbox_common import (
    InvalidPath,
    OutsideRoot,
    kind_of,
    resolve_inside,
    validate_root,
)


@pytest.fixture
def root(tmp_path):
    r = tmp_path / "root"
    r.mkdir()
    (r / "a").mkdir()
    return str(r)


def test_dotdot_escape_refused(root):
    with pytest.raises(OutsideRoot):
        resolve_inside(root, os.path.join(root, "a", "..", ".."))


def test_sibling_prefix_refused(tmp_path, root):
    evil = tmp_path / "root-evil"
    evil.mkdir()
    with pytest.raises(OutsideRoot):
        resolve_inside(root, str(evil))


def test_symlink_component_refused(tmp_path, root):
    outside = tmp_path / "outside"
    outside.mkdir()
    os.symlink(outside, os.path.join(root, "link"))
    with pytest.raises(OutsideRoot):
        resolve_inside(root, os.path.join(root, "link"))


def test_hidden_component_refused(root):
    os.makedirs(os.path.join(root, ".secret"))
    with pytest.raises(InvalidPath):
        resolve_inside(root, os.path.join(root, ".secret"))


def test_nul_byte_invalid(root):
    with pytest.raises(InvalidPath):
        resolve_inside(root, root + "/a\0b")


def test_filesystem_root_rejected():
    with pytest.raises(InvalidPath):
        validate_root("/")


def test_kind_of_heic_is_image():
    assert kind_of("a.HEIC") == "image"
