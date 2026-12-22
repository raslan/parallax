import os
import unicodedata

import pytest

from app.services import folder_merge
from app.services.folder_merge import OverlappingMerge, plan_merge


def _make(root, *names):
    for name in names:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x")


def _plan(tmp_path, source=(), dest=()):
    src, dst = tmp_path / "src", tmp_path / "dst"
    src.mkdir(exist_ok=True)
    dst.mkdir(exist_ok=True)
    _make(src, *source)
    _make(dst, *dest)
    return plan_merge(str(src), str(dst), mounts=["/"])


def _named(tmp_path, plan):
    """The moves as {source path below src: destination path below dst}."""
    src, dst = str(tmp_path / "src"), str(tmp_path / "dst")
    return {os.path.relpath(a, src): os.path.relpath(b, dst) for a, b in plan.moves}


def test_free_names_keep_their_names(tmp_path):
    plan = _plan(tmp_path, ["a.jpg", "sub/x.jpg"], ["other.jpg"])
    assert _named(tmp_path, plan) == {"a.jpg": "a.jpg", "sub/x.jpg": "sub/x.jpg"}
    assert plan.renamed == 0
    assert not plan.copies


def test_clash_suffixes_the_source(tmp_path):
    plan = _plan(tmp_path, ["x.jpg"], ["x.jpg"])
    assert _named(tmp_path, plan) == {"x.jpg": "x (1).jpg"}
    assert plan.renamed == 1


def test_clash_skips_a_taken_suffix(tmp_path):
    plan = _plan(tmp_path, ["x.jpg"], ["x.jpg", "x (1).jpg"])
    assert _named(tmp_path, plan) == {"x.jpg": "x (2).jpg"}


def test_suffix_leaves_the_other_source_names_alone(tmp_path):
    plan = _plan(tmp_path, ["x.jpg", "x (1).jpg"], ["x.jpg"])
    assert _named(tmp_path, plan) == {"x.jpg": "x (2).jpg", "x (1).jpg": "x (1).jpg"}
    assert plan.renamed == 1


@pytest.mark.parametrize("taken", ["v.mp4", "v.nfo"])
def test_sidecars_follow_their_media(tmp_path, taken):
    names = ["v.mp4", "v.en.srt", "v.nfo", "v-thumb.jpg", "v-poster.png", "v-fanart.jpg"]
    plan = _plan(tmp_path, names, [taken])
    assert _named(tmp_path, plan) == {
        "v.mp4": "v (1).mp4",
        "v.en.srt": "v (1).en.srt",
        "v.nfo": "v (1).nfo",
        "v-thumb.jpg": "v (1)-thumb.jpg",
        "v-poster.png": "v (1)-poster.png",
        "v-fanart.jpg": "v (1)-fanart.jpg",
    }
    assert plan.renamed == 6


def test_media_of_another_stem_is_not_a_sidecar(tmp_path):
    names = ["a.mp4", "a.part2.mp4", "a.part2.srt", "a-poster-art.jpg"]
    plan = _plan(tmp_path, names, ["a.mp4"])
    assert _named(tmp_path, plan) == {
        "a.mp4": "a (1).mp4",
        "a.part2.mp4": "a.part2.mp4",
        "a.part2.srt": "a.part2.srt",
        "a-poster-art.jpg": "a-poster-art.jpg",
    }


@pytest.mark.parametrize(("photo", "clip"), [("p.heic", "p.mov"), ("IMG.HEIC", "img.mov")])
def test_live_photo_pair_stays_paired(tmp_path, photo, clip):
    plan = _plan(tmp_path, [photo, clip], [clip])
    stems = {os.path.splitext(name)[0] for name in _named(tmp_path, plan).values()}
    assert stems == {f"{os.path.splitext(photo)[0]} (1)", f"{os.path.splitext(clip)[0]} (1)"}


def test_originals_inside_source_are_planned(tmp_path):
    ignored = ["_originals/.ignore", "_originals/video/.plexignore"]
    plan = _plan(tmp_path, [*ignored, "_originals/video/v.mp4"], ignored)
    assert _named(tmp_path, plan) == {"_originals/video/v.mp4": "_originals/video/v.mp4"}


def test_ignore_files_move_when_the_destination_has_none(tmp_path):
    plan = _plan(tmp_path, ["_originals/.ignore"])
    assert _named(tmp_path, plan) == {"_originals/.ignore": "_originals/.ignore"}


def test_symlink_is_moved_as_a_link(tmp_path):
    _make(tmp_path, "elsewhere/inside.jpg", "src/real.jpg", "dst/linked/keep.jpg")
    os.symlink(tmp_path / "elsewhere", tmp_path / "src" / "linked")
    os.symlink("nowhere", tmp_path / "src" / "dangling.jpg")
    plan = _plan(tmp_path)
    assert _named(tmp_path, plan) == {
        "real.jpg": "real.jpg",
        "linked": "linked (1)",
        "dangling.jpg": "dangling.jpg",
    }
    assert str(tmp_path / "src" / "linked") not in plan.folders


def test_a_destination_link_is_never_merged_into(tmp_path):
    _make(tmp_path, "elsewhere/keep.jpg", "src/d/x.jpg")
    (tmp_path / "dst").mkdir()
    os.symlink(tmp_path / "elsewhere", tmp_path / "dst" / "d")
    plan = _plan(tmp_path)
    assert _named(tmp_path, plan) == {"d/x.jpg": "d (1)/x.jpg"}


def test_file_and_folder_of_one_name_are_suffixed(tmp_path):
    plan = _plan(tmp_path, ["a.b/x.jpg", "c"], ["a.b", "c/y.jpg"])
    assert _named(tmp_path, plan) == {"a.b/x.jpg": "a.b (1)/x.jpg", "c": "c (1)"}
    assert plan.renamed == 1


def test_folders_and_fresh_cover_every_source_directory(tmp_path):
    (tmp_path / "src" / "empty").mkdir(parents=True)
    plan = _plan(tmp_path, ["old/x.jpg", "new/y.jpg"], ["old/z.jpg"])
    src, dst = str(tmp_path / "src"), str(tmp_path / "dst")
    assert plan.folders == {
        src: dst,
        f"{src}/old": f"{dst}/old",
        f"{src}/new": f"{dst}/new",
        f"{src}/empty": f"{dst}/empty",
    }
    assert plan.fresh == {f"{dst}/new", f"{dst}/empty"}


def test_nfc_and_nfd_names_clash(tmp_path):
    nfc, nfd = (unicodedata.normalize(form, "é") for form in ("NFC", "NFD"))
    plan = _plan(tmp_path, [f"{nfd}.jpg", f"d{nfd}/x.jpg"], [f"{nfc}.jpg", f"d{nfc}/x.jpg"])
    assert _named(tmp_path, plan) == {
        f"{nfd}.jpg": f"{nfd} (1).jpg",
        f"d{nfd}/x.jpg": f"d{nfc}/x (1).jpg",
    }


def test_nfc_and_nfd_twins_in_the_source_get_two_names(tmp_path):
    nfc, nfd = (unicodedata.normalize(form, "é") for form in ("NFC", "NFD"))
    plan = _plan(tmp_path, [f"{nfc}.jpg", f"{nfd}.jpg"])
    targets = [unicodedata.normalize("NFC", name) for name in _named(tmp_path, plan).values()]
    assert sorted(targets) == sorted([f"{nfc}.jpg", f"{nfc} (1).jpg"])


def test_names_differing_only_in_case_clash(tmp_path):
    plan = _plan(tmp_path, ["X.jpg", "D"], ["x.jpg", "d"])
    assert _named(tmp_path, plan) == {"X.jpg": "X (1).jpg", "D": "D (1)"}


def test_case_twins_in_the_source_get_distinct_names(tmp_path):
    plan = _plan(tmp_path, ["a.mp4", "A.mp4", "a.srt"], ["a.mp4"])
    targets = [name.casefold() for name in _named(tmp_path, plan).values()]
    assert len(set(targets)) == 3
    assert "a.mp4" not in targets


@pytest.mark.parametrize("used", ["v (1).mkv", "V (1).en.srt", "v (1)-thumb.jpg"])
def test_media_never_takes_a_stem_already_in_use(tmp_path, used):
    plan = _plan(tmp_path, ["v.mp4"], ["v.mp4", used])
    assert _named(tmp_path, plan) == {"v.mp4": "v (2).mp4"}


def test_a_lone_file_may_share_a_stem(tmp_path):
    plan = _plan(tmp_path, ["n.txt"], ["n.txt", "n (1).log"])
    assert _named(tmp_path, plan) == {"n.txt": "n (1).txt"}


@pytest.mark.parametrize("char", ["v", "é"])
def test_a_suffix_trims_the_stem_to_fit_the_name_limit(tmp_path, char):
    stem = char * (247 // len(char.encode()))
    names = [f"{stem}.mp4", f"{stem}.en.srt"]
    plan = _plan(tmp_path, names, names[:1])
    new = _named(tmp_path, plan)
    video, subtitle = (new[name] for name in names)
    assert all(len(name.encode()) <= 255 for name in new.values())
    assert video.removesuffix(" (1).mp4") == subtitle.removesuffix(" (1).en.srt")
    assert stem.startswith(video.removesuffix(" (1).mp4"))


def test_an_overlong_extension_is_trimmed_too(tmp_path):
    name = "n." + "e" * 253
    plan = _plan(tmp_path, [name], [name])
    new = _named(tmp_path, plan)[name]
    assert len(new.encode()) == 255
    assert new.endswith(" (1)")


@pytest.mark.parametrize("below", ["a/x.jpg", "a/a/x.jpg"])
def test_overlapping_merge_is_refused(tmp_path, below):
    _make(tmp_path, f"b/a/{below}")
    with pytest.raises(OverlappingMerge):
        plan_merge(str(tmp_path / "b" / "a"), str(tmp_path / "b"), mounts=["/"])


def test_merge_into_a_parent_without_overlap_is_planned(tmp_path):
    _make(tmp_path, "b/a/x.jpg")
    plan = plan_merge(str(tmp_path / "b" / "a"), str(tmp_path / "b"), mounts=["/"])
    assert plan.moves == [(str(tmp_path / "b" / "a" / "x.jpg"), str(tmp_path / "b" / "x.jpg"))]


def test_copies_true_only_across_mounts(tmp_path):
    _plan(tmp_path, ["x.jpg"])
    src, dst = str(tmp_path / "src"), str(tmp_path / "dst")
    assert plan_merge(src, dst, mounts=["/", dst]).copies
    assert not plan_merge(src, dst, mounts=["/", str(tmp_path)]).copies
    assert not plan_merge(src, dst, mounts=["/", f"{dst}-other"]).copies


def test_a_mount_inside_the_source_means_copying(tmp_path):
    _plan(tmp_path, ["sub/x.jpg"])
    src, dst = str(tmp_path / "src"), str(tmp_path / "dst")
    assert plan_merge(src, dst, mounts=["/", f"{src}/sub"]).copies


def test_mount_points_are_read_and_decoded(tmp_path):
    table = tmp_path / "mountinfo"
    table.write_text(
        "22 1 8:1 / / rw - ext4 /dev/sda1 rw\n"
        "23 22 8:1 /m /media/my\\040disk\\134x rw shared:1 - ext4 /dev/sda1 rw\n"
    )
    assert folder_merge._mount_points(str(table)) == ["/", "/media/my disk\\x"]
    assert "/" in folder_merge._mount_points()
