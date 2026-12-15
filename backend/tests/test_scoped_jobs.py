import os

import pytest

from app.models.file import File, FileStatus
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import image_extract, image_scanner, phash_scanner
from app.services.scope import in_scope, resolve_scope

API = "/api/libraries"
ROUTES = ["phash-scan", "find-duplicates"]


def test_resolve_scope_defaults_to_recursing_and_refuses_escapes():
    assert resolve_scope("/m", None, None) is None
    assert resolve_scope("/m", "a/b", None) == ("/m/a/b", True)
    assert resolve_scope("/m/", "a", False) == ("/m/a", False)
    assert resolve_scope("/m", "", None) == ("/m", True)
    for bad in ["..", "a/../..", "/etc", "../m2"]:
        with pytest.raises(ValueError):
            resolve_scope("/m", bad, None)


def test_in_scope_tells_a_folder_from_its_neighbour_and_its_children():
    assert in_scope("/m/x.mp4", None)
    assert in_scope("/m/a/x.mp4", ("/m/a", False))
    assert not in_scope("/m/a/b/x.mp4", ("/m/a", False))
    assert in_scope("/m/a/b/x.mp4", ("/m/a", True))
    assert not in_scope("/m/ab/x.mp4", ("/m/a", True))


def test_a_folder_the_page_names_in_nfc_matches_files_stored_in_nfd():
    nfc, nfd = "Café", "Café"
    assert nfc != nfd
    scope = resolve_scope("/m", nfc, None)
    assert scope == (f"/m/{nfc}", True)
    assert in_scope(f"/m/{nfd}/x.mp4", scope)
    assert in_scope(f"/m/{nfd}/x.mp4", resolve_scope("/m", nfc, False))
    assert not in_scope(f"/m/{nfd}/deeper/x.mp4", resolve_scope("/m", nfc, False))
    # a library root stored in NFD still contains its own folders
    assert resolve_scope(f"/{nfd}", "sub", None) == (f"/{nfc}/sub", True)


def _library_with_a_file(env):
    root = env.root / "m"
    root.mkdir(exist_ok=True)
    s = env.Session()
    lib = Library(name="Movies", path=str(root))
    s.add(lib)
    s.commit()
    lib_id = lib.id
    s.add(File(library_id=lib_id, path=str(root / "a.mp4"), filename="a.mp4", extension="mp4"))
    s.commit()
    s.close()
    return lib_id


@pytest.mark.parametrize("route", ROUTES)
def test_the_job_gets_the_folder_as_a_scope(lib_env, route):
    lib_id = _library_with_a_file(lib_env)
    root = str(lib_env.root / "m")

    def post(**params):
        # The queue is faked, so the job row it made stays pending and would answer 409.
        s = lib_env.Session()
        s.query(Job).delete()
        s.commit()
        s.close()
        r = lib_env.client.post(f"{API}/{lib_id}/{route}", params=params)
        assert r.status_code == 202
        return lib_env.enqueued[-1][2][-1]

    assert post() is None
    assert post(folder="sub") == (os.path.join(root, "sub"), True)
    assert post(folder="sub", recurse=False) == (os.path.join(root, "sub"), False)


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("folder", ["..", "a/../../x", "/etc"])
def test_a_folder_outside_the_library_is_refused(lib_env, route, folder):
    lib_id = _library_with_a_file(lib_env)
    before = len(lib_env.enqueued)

    r = lib_env.client.post(f"{API}/{lib_id}/{route}", params={"folder": folder})

    assert r.status_code == 400
    assert len(lib_env.enqueued) == before


def test_a_scoped_phash_scan_touches_only_the_files_in_scope(fs_db, monkeypatch):
    monkeypatch.setattr(phash_scanner, "_extract_phash_frames", lambda *a, **k: [7])
    monkeypatch.setattr(phash_scanner, "SessionLocal", fs_db)
    s = fs_db()
    lib = Library(name="Movies", path="/m")
    s.add(lib)
    s.commit()
    names = ["top.mp4", "a/in.mp4", "a/b/deep.mp4", "ab/near.mp4"]
    for n in names:
        s.add(
            File(
                library_id=lib.id,
                path=f"/m/{n}",
                filename=os.path.basename(n),
                extension="mp4",
                status=FileStatus.DONE,
            )
        )
    s.commit()

    def run(scope):
        job = Job(type=JobType.PHASH_SCAN, status=JobStatus.PENDING, library_id=lib.id)
        s.add(job)
        s.commit()
        phash_scanner.scan_phash_library(lib.id, job.id, False, scope)
        s.expire_all()
        return {f.path for f in s.query(File).filter(File.phash.isnot(None))}

    assert run(("/m/a", False)) == {"/m/a/in.mp4"}
    assert run(("/m/a", True)) == {"/m/a/in.mp4", "/m/a/b/deep.mp4"}
    assert len(run(None)) == 4
    s.close()


IMAGE_ROUTES = ["extract-phash", "scan-content"]


def _image_library(env, names, status="scanned"):
    root = env.root / "p"
    root.mkdir(exist_ok=True)
    s = env.Session()
    lib = ImageLibrary(name="Pics", path=str(root))
    s.add(lib)
    s.commit()
    lib_id = lib.id
    for n in names:
        s.add(
            ImageFile(
                library_id=lib_id,
                path=str(root / n),
                filename=os.path.basename(n),
                extension="jpg",
                size=1,
                status=status,
            )
        )
    s.commit()
    s.close()
    return lib_id, str(root)


@pytest.mark.parametrize("route", IMAGE_ROUTES)
def test_the_image_job_gets_the_folder_and_counts_inside_it(lib_env, route):
    lib_id, root = _image_library(lib_env, ["top.jpg", "sub/in.jpg", "sub/deep/x.jpg"])

    def post(**params):
        s = lib_env.Session()
        s.query(Job).delete()
        s.commit()
        s.close()
        r = lib_env.client.post(f"/api/images/{route}", params={"library_id": lib_id, **params})
        assert r.status_code == 202
        return lib_env.enqueued[-1][2][-1], r.json()["missing"]

    assert post() == (None, 3)
    assert post(folder="sub") == ((os.path.join(root, "sub"), True), 2)
    assert post(folder="sub", recurse=False) == ((os.path.join(root, "sub"), False), 1)


@pytest.mark.parametrize("route", IMAGE_ROUTES)
def test_an_image_folder_needs_its_library_and_stays_inside_it(lib_env, route):
    lib_id, _ = _image_library(lib_env, ["a.jpg"])
    url = f"/api/images/{route}"

    assert lib_env.client.post(url, params={"folder": "sub"}).status_code == 400
    escaped = lib_env.client.post(url, params={"library_id": lib_id, "folder": ".."})
    assert escaped.status_code == 400
    assert lib_env.enqueued == []


def test_a_scoped_image_phash_job_touches_only_the_files_in_scope(fs_db, monkeypatch):
    monkeypatch.setattr(image_extract, "SessionLocal", fs_db)
    monkeypatch.setattr(image_scanner, "_load_image_for_scan", lambda *a: ({}, None))
    monkeypatch.setattr(image_scanner, "_phash_from_array", lambda arr: 7)
    s = fs_db()
    lib = ImageLibrary(name="Pics", path="/m")
    s.add(lib)
    s.commit()
    for n in ["top.jpg", "a/in.jpg", "a/b/deep.jpg"]:
        s.add(
            ImageFile(
                library_id=lib.id,
                path=f"/m/{n}",
                filename=os.path.basename(n),
                extension="jpg",
                size=1,
            )
        )
    s.commit()

    def run(scope):
        job = Job(type=JobType.IMAGE_DUPLICATES, status=JobStatus.PENDING, library_id=lib.id)
        s.add(job)
        s.commit()
        image_extract.extract_image_phash(lib.id, job.id, scope)
        s.expire_all()
        return {f.path for f in s.query(ImageFile).filter(ImageFile.phash.isnot(None))}

    assert run(("/m/a", False)) == {"/m/a/in.jpg"}
    assert run(("/m/a", True)) == {"/m/a/in.jpg", "/m/a/b/deep.jpg"}
    assert len(run(None)) == 3
    s.close()
