import os

import pytest

from app.models.file import File, FileStatus
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import phash_scanner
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
