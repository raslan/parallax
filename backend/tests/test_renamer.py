import os

import pytest

from app.models.file import File
from app.models.library import Library
from app.models.original import Backup


def test_guess_file_episodes_standard_naming():
    from app.services.renamer import guess_file_episodes

    files = [
        "/media/The Wire/The.Wire.S02E01.720p.WEB-DL.x264-GROUP.mp4",
        "/media/The Wire/The.Wire.S02E02.1080p.WEB-DL.x264-YIFY.mp4",
    ]
    result = guess_file_episodes(files)

    assert len(result) == 2
    assert result[0] == {"file_path": files[0], "season": 2, "episode": 1}
    assert result[1] == {"file_path": files[1], "season": 2, "episode": 2}


def test_guess_file_episodes_unparseable_filename_returns_none():
    from app.services.renamer import guess_file_episodes

    files = ["/media/random-download-8f3a91.mp4"]
    result = guess_file_episodes(files)

    assert result == [{"file_path": files[0], "season": None, "episode": None}]


def test_guess_file_episodes_multi_episode_release_takes_first():
    from app.services.renamer import guess_file_episodes

    files = ["/media/Show.Name.S01E01E02.720p.mp4"]
    result = guess_file_episodes(files)

    assert result[0]["season"] == 1
    assert result[0]["episode"] == 1


def test_guess_file_episodes_preserves_order_and_length():
    from app.services.renamer import guess_file_episodes

    files = [f"/media/Show.S03E{n:02d}.mp4" for n in range(1, 6)]
    result = guess_file_episodes(files)

    assert [r["file_path"] for r in result] == files
    assert [r["episode"] for r in result] == [1, 2, 3, 4, 5]


def test_compute_ops_target_dir_moves_folder_into_it(tmp_path):
    from app.services.renamer import compute_ops

    src = tmp_path / "some.badly.named.folder"
    src.mkdir()
    movie = src / "movie.mkv"
    movie.touch()
    dest = tmp_path / "Movies"
    dest.mkdir()

    _file_ops, folder_ops, _unplaced = compute_ops(
        str(src),
        "movie",
        {"title": "The Matrix", "year": 1999},
        [{"file_path": str(movie)}],
        target_dir=str(dest),
    )

    assert len(folder_ops) == 1
    assert folder_ops[0]["new_path"] == str(dest / "The Matrix (1999)")


def test_compute_ops_no_target_dir_renames_in_place(tmp_path):
    from app.services.renamer import compute_ops

    src = tmp_path / "some.badly.named.folder"
    src.mkdir()
    movie = src / "movie.mkv"
    movie.touch()

    _file_ops, folder_ops, _unplaced = compute_ops(
        str(src),
        "movie",
        {"title": "The Matrix", "year": 1999},
        [{"file_path": str(movie)}],
    )

    assert folder_ops[0]["new_path"] == str(tmp_path / "The Matrix (1999)")


def test_compute_ops_tv_folder_and_files_carry_the_year(tmp_path):
    from app.services.renamer import compute_ops

    src = tmp_path / "bad.name"
    src.mkdir()
    ep = src / "ep1.mkv"
    ep.touch()

    file_ops, folder_ops, _unplaced = compute_ops(
        str(src),
        "tv",
        {"title": "The Office", "year": 2005},
        [{"file_path": str(ep), "season_number": 1, "episode_number": 1, "episode_name": "Pilot"}],
    )

    assert folder_ops[0]["new_path"] == str(tmp_path / "The Office (2005)")
    assert file_ops[0]["new_path"] == str(
        tmp_path / "bad.name" / "Season 01" / "The Office (2005) - S01E01 - Pilot.mkv"
    )


def test_compute_ops_tv_without_a_year_keeps_the_plain_name(tmp_path):
    from app.services.renamer import compute_ops

    src = tmp_path / "bad.name"
    src.mkdir()
    ep = src / "ep1.mkv"
    ep.touch()

    file_ops, folder_ops, _unplaced = compute_ops(
        str(src),
        "tv",
        {"title": "Show", "year": None},
        [{"file_path": str(ep), "season_number": 1, "episode_number": 1, "episode_name": "One"}],
    )

    assert folder_ops[0]["new_path"] == str(tmp_path / "Show")
    assert file_ops[0]["new_path"] == str(
        tmp_path / "bad.name" / "Season 01" / "Show - S01E01 - One.mkv"
    )


def test_compute_ops_season_zero_is_not_coerced_to_one(tmp_path):
    from app.services.renamer import compute_ops

    src = tmp_path / "bad.name"
    src.mkdir()
    ep = src / "special.mkv"
    ep.touch()

    file_ops, _folder_ops, _unplaced = compute_ops(
        str(src),
        "tv",
        {"title": "Show", "year": None},
        [
            {
                "file_path": str(ep),
                "season_number": 0,
                "episode_number": 1,
                "episode_name": "Blooper",
            }
        ],
    )

    assert file_ops[0]["new_path"] == str(
        tmp_path / "bad.name" / "Season 00" / "Show - S00E01 - Blooper.mkv"
    )


@pytest.mark.media
def test_preview_season_zero_reaches_nfo_and_artwork(tmp_path, client):
    src = tmp_path / "bad.name"
    src.mkdir()
    ep = src / "special.mkv"
    ep.touch()

    resp = client.post(
        "/api/identify/preview",
        json={
            "folder_path": str(src),
            "type": "tv",
            "title": "Show",
            "mappings": [{"file_path": str(ep), "season_number": 0, "episode_number": 1}],
            "write_nfo": True,
        },
    )

    assert resp.status_code == 200
    data = resp.json()
    assert data["artwork"]["season"] == 0
    season_nfo = next(o for o in data["nfo_ops"] if o["path"].endswith("S00E01 - Episode 1.nfo"))
    assert "<season>0</season>" in season_nfo["content"]


def test_preview_reports_unplaced_subtitles(tmp_path, client):
    (tmp_path / "Subs").mkdir()
    (tmp_path / "Subs" / "2_English.srt").touch()
    (tmp_path / "a.mkv").touch()
    (tmp_path / "b.mkv").touch()

    resp = client.post(
        "/api/identify/preview",
        json={
            "folder_path": str(tmp_path),
            "type": "tv",
            "title": "Show",
            "mappings": [
                {"file_path": str(tmp_path / "a.mkv"), "season_number": 1, "episode_number": 2},
                {"file_path": str(tmp_path / "b.mkv"), "season_number": 2, "episode_number": 2},
            ],
        },
    )

    assert resp.status_code == 200
    assert resp.json()["unplaced_subtitles"] == [str(tmp_path / "Subs" / "2_English.srt")]


def test_list_files_route_includes_file_guesses(tmp_path, client):
    show_dir = tmp_path / "The Wire"
    show_dir.mkdir()
    (show_dir / "The.Wire.S02E01.720p.WEB-DL.x264-GROUP.mp4").touch()
    (show_dir / "The.Wire.S02E02.1080p.WEB-DL.x264-YIFY.mp4").touch()

    resp = client.get("/api/identify/files", params={"path": str(show_dir)})

    assert resp.status_code == 200
    data = resp.json()
    assert len(data["files"]) == 2
    assert data["guess"]["type"] == "tv"
    assert len(data["file_guesses"]) == len(data["files"])
    seasons = {g["season"] for g in data["file_guesses"]}
    episode_numbers = {g["episode"] for g in data["file_guesses"]}
    assert seasons == {2}
    assert episode_numbers == {1, 2}
    assert [g["file_path"] for g in data["file_guesses"]] == data["files"]


def _videos(folder, *names):
    """Each file holds its own name, so what was moved over another shows."""
    for name in names:
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(name)
    return [str(folder / name) for name in names]


def _contents(root):
    return sorted(p.read_text() for p in root.rglob("*") if p.is_file())


def _identify(client, folder, kind, slots):
    """Preview, then Apply when the preview allows it. `slots`: file name -> episode or None."""
    listed = client.get("/api/identify/files", params={"path": str(folder)}).json()["files"]
    mappings = [
        {"file_path": f, "season_number": 1, "episode_number": slots.get(os.path.basename(f))}
        for f in listed
    ]
    body = {"folder_path": str(folder), "type": kind, "title": "Film", "year": 2010}
    preview = client.post("/api/identify/preview", json=body | {"mappings": mappings})
    if preview.status_code != 200:
        return preview
    ops = {key: preview.json()[key] for key in ("file_ops", "folder_ops")}
    return client.post("/api/identify/apply", json=ops)


def test_a_movie_folders_other_videos_keep_their_names(client, tmp_path):
    names = ("film.mkv", "trailer.mkv", "extras/making of.mkv")
    _videos(tmp_path / "bad", *names)

    reply = _identify(client, tmp_path / "bad", "movie", {"film.mkv": 1})

    assert reply.json()["failures"] == []
    new = tmp_path / "Film (2010)"
    assert (new / "Film (2010).mkv").read_text() == "film.mkv"
    assert _contents(new) == sorted(names)
    assert (new / "trailer.mkv").is_file() and (new / "extras" / "making of.mkv").is_file()


def test_unmatched_files_with_one_name_are_all_kept(client, tmp_path):
    names = ("a/clip.mkv", "b/clip.mkv", "c/clip.mkv")
    _videos(tmp_path / "bad", *names)

    _identify(client, tmp_path / "bad", "tv", {})

    unmatched = tmp_path / "Film (2010)" / "Unmatched"
    assert sorted(p.name for p in unmatched.iterdir()) == [
        "clip (2).mkv",
        "clip (3).mkv",
        "clip.mkv",
    ]
    assert _contents(unmatched) == sorted(names)


@pytest.mark.parametrize("kind", ["movie", "tv"])
def test_backups_are_not_taken_for_videos_to_rename(client, tmp_path, kind):
    kept = "_originals/video/film.mkv"
    _videos(tmp_path / "bad", kept, "film.mkv")

    reply = _identify(client, tmp_path / "bad", kind, {"film.mkv": 1})

    assert reply.json()["failures"] == []
    assert (tmp_path / "Film (2010)" / kept).read_text() == kept


def test_a_name_that_is_taken_is_refused_in_the_preview_and_moves_nothing(client, tmp_path):
    names = ("Film (2010).mkv", "other.mkv")
    folder = tmp_path / "bad"
    old, other = _videos(folder, *names)

    preview = _identify(client, folder, "movie", {"other.mkv": 1})
    assert preview.status_code == 409
    assert "“Film (2010).mkv” is already there" in preview.json()["detail"]

    # What a page that never saw the refusal would send.
    for ops in (
        [{"old_path": other, "new_path": old}],
        [{"old_path": path, "new_path": str(folder / "same.mkv")} for path in (old, other)],
        [{"old_path": old, "new_path": other}, {"old_path": other, "new_path": old}],
    ):
        reply = client.post("/api/identify/apply", json={"file_ops": ops, "folder_ops": []})
        assert reply.status_code == 409
        assert [(folder / name).read_text() for name in names] == list(names)
        assert len(list(folder.iterdir())) == 2


def test_episodes_that_all_move_up_one_number_do_not_land_on_each_other(lib_env, tmp_path):
    folder = tmp_path / "Show"
    first, second, third = _videos(folder, "E01.mkv", "E02.mkv", "E03.mkv")
    fourth = str(folder / "E04.mkv")
    with lib_env.Session() as db:
        library = Library(name="L", path=str(tmp_path))
        db.add(library)
        db.flush()
        rows = [
            File(library_id=library.id, path=p, filename=os.path.basename(p), size=1)
            for p in (first, second, third)
        ]
        db.add_all(rows)
        db.commit()
        ids = [row.id for row in rows]
    moves = [(first, second), (second, third), (third, fourth)]

    reply = lib_env.client.post(
        "/api/identify/apply",
        json={"file_ops": [{"old_path": a, "new_path": b} for a, b in moves], "folder_ops": []},
    )

    assert reply.json()["failures"] == []
    assert [open(p).read() for p in (second, third, fourth)] == ["E01.mkv", "E02.mkv", "E03.mkv"]
    with lib_env.Session() as db:
        assert [db.get(File, i).path for i in ids] == [second, third, fourth]


def test_a_renamed_files_backup_is_restored_under_its_new_name(lib_env, tmp_path):
    (old,) = _videos(tmp_path / "Show", "bad.mkv")
    new = str(tmp_path / "Show" / "Season 01" / "E01.mkv")
    with lib_env.Session() as db:
        backup = Backup(kind="video", original_path=old, backup_path="/b.mkv", backup_size=1)
        backup.result_path = old
        db.add(backup)
        db.commit()
    ops = [{"old_path": old, "new_path": new}]

    lib_env.client.post("/api/identify/apply", json={"file_ops": ops, "folder_ops": []})

    with lib_env.Session() as db:
        backup = db.query(Backup).one()
        assert (backup.original_path, backup.result_path) == (new, new)


def test_a_link_is_not_renamed_over_the_file_it_points_to(client, tmp_path):
    (film,) = _videos(tmp_path / "bad", "Film.mkv")
    link = tmp_path / "bad" / "film.mkv"
    link.symlink_to(film)
    ops = [{"old_path": str(link), "new_path": film}]

    reply = client.post("/api/identify/apply", json={"file_ops": ops, "folder_ops": []})

    assert reply.status_code == 409
    assert open(film).read() == "Film.mkv" and not os.path.islink(film)


def test_two_more_subtitles_in_one_language_each_get_a_name(client, tmp_path):
    folder = tmp_path / "Film (2010)"
    episode = "Season 01/Film (2010) - S01E01 - Episode 1"
    subs = (f"{episode}.en.srt", "Subs/1_English.srt", "Subs/1 English.srt")
    _videos(folder, f"{episode}.mkv", *subs)

    reply = _identify(client, folder, "tv", {os.path.basename(episode) + ".mkv": 1})

    assert reply.status_code == 200 and reply.json()["failures"] == []
    assert sorted(p.read_text() for p in folder.rglob("*.srt")) == sorted(subs)
