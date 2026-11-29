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

    # guessit returns a list for "S01E01E02"-style multi-episode releases —
    # this must not raise, and must resolve to a single int.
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
    # file_guesses is parallel to files, same order
    assert [g["file_path"] for g in data["file_guesses"]] == data["files"]
