"""Adopting subtitles out of `Subs/`-style folders: matching them to a video and
naming them for it, so the Subtitles page can find them after Identify moves the
videos into season folders."""


def test_subs_folder_subtitle_matches_by_episode_number(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    subs = tmp_path / "Subs"
    subs.mkdir()
    wanted = subs / "2_English.srt"
    wanted.touch()

    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep2.mkv"), "season_number": 1, "episode_number": 2}],
        str(tmp_path),
    )
    ops, unplaced = index.ops(lambda p: "/final/Show - S01E02 - Two.mkv")

    assert unplaced == []
    assert ops == [{"old_path": str(wanted), "new_path": "/final/Show - S01E02 - Two.en.srt"}]


def test_ambiguous_episode_number_is_unplaced(tmp_path):
    """A show-root Subs/ with '2_English.srt' and episodes 2 in two seasons must not guess."""
    from app.services.subtitle_adopt import build_subs_index

    (tmp_path / "Subs").mkdir()
    (tmp_path / "Subs" / "2_English.srt").touch()
    index = build_subs_index(
        [
            {"file_path": str(tmp_path / "a.mkv"), "season_number": 1, "episode_number": 2},
            {"file_path": str(tmp_path / "b.mkv"), "season_number": 2, "episode_number": 2},
        ],
        str(tmp_path),
    )
    ops, unplaced = index.ops(lambda p: "/final/x.mkv")

    assert ops == []
    assert unplaced == [str(tmp_path / "Subs" / "2_English.srt")]


def test_two_subtitles_of_one_language_are_both_kept(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    subs = tmp_path / "Subs"
    subs.mkdir()
    (subs / "English.srt").touch()
    (subs / "English (SDH).srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep1.mkv"), "season_number": 1, "episode_number": 1}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E01 - One.mkv")

    assert sorted(op["new_path"] for op in ops) == [
        "/f/Show - S01E01 - One.en.sdh.srt",
        "/f/Show - S01E01 - One.en.srt",
    ]


def test_dvd_idx_sub_pair_moves_together(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    subs = tmp_path / "Subs"
    subs.mkdir()
    (subs / "2_English.idx").touch()
    (subs / "2_English.sub").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep2.mkv"), "season_number": 1, "episode_number": 2}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E02 - Two.mkv")

    assert sorted(op["new_path"] for op in ops) == [
        "/f/Show - S01E02 - Two.en.idx",
        "/f/Show - S01E02 - Two.en.sub",
    ]


def test_unreadable_language_moves_as_und(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    subs = tmp_path / "Subs"
    subs.mkdir()
    (subs / "2.srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep2.mkv"), "season_number": 1, "episode_number": 2}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E02 - Two.mkv")

    assert ops[0]["new_path"] == "/f/Show - S01E02 - Two.und.srt"


def test_movie_subs_folder_adopts_every_subtitle(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    subs = tmp_path / "Subs"
    subs.mkdir()
    (subs / "English.srt").touch()
    (subs / "French.srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "movie.mkv"), "season_number": None, "episode_number": None}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/The Matrix (1999).mkv")

    assert sorted(op["new_path"] for op in ops) == [
        "/f/The Matrix (1999).en.srt",
        "/f/The Matrix (1999).fr.srt",
    ]


def test_an_existing_subtitle_at_the_target_is_never_overwritten(tmp_path):
    """Re-running Identify over an organized show: the season folder already holds
    `...en.srt`, and a new one in Subs/ must not clobber it."""
    from app.services.subtitle_adopt import build_subs_index

    season = tmp_path / "Season 01"
    season.mkdir()
    final_video = season / "Show - S01E01 - One.mkv"
    final_video.touch()
    (season / "Show - S01E01 - One.en.srt").touch()  # already there

    subs = tmp_path / "Subs"
    subs.mkdir()
    (subs / "1_English.srt").touch()

    index = build_subs_index(
        [{"file_path": str(final_video), "season_number": 1, "episode_number": 1}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: str(final_video))

    assert ops[0]["new_path"] != str(season / "Show - S01E01 - One.en.srt")
    assert ops[0]["new_path"] == str(season / "Show - S01E01 - One.en.v2.srt")


def test_a_hearing_impaired_suffix_keeps_its_language_and_marker(tmp_path):
    """`<stem>.en.hi.srt` is the app's own HI format; re-running Identify must not
    flatten it to `.und`."""
    from app.services.subtitle_adopt import build_subs_index

    (tmp_path / "ep1.en.hi.srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep1.mkv"), "season_number": 1, "episode_number": 1}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E01 - One.mkv")

    assert ops[0]["new_path"] == "/f/Show - S01E01 - One.en.hi.srt"


def test_a_sdh_suffix_keeps_its_language_and_marker(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    (tmp_path / "ep1.en.sdh.srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep1.mkv"), "season_number": 1, "episode_number": 1}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E01 - One.mkv")

    assert ops[0]["new_path"] == "/f/Show - S01E01 - One.en.sdh.srt"


def test_subtitle_already_named_for_the_video_is_moved_unchanged(tmp_path):
    from app.services.subtitle_adopt import build_subs_index

    (tmp_path / "ep1.en.srt").touch()
    index = build_subs_index(
        [{"file_path": str(tmp_path / "ep1.mkv"), "season_number": 1, "episode_number": 1}],
        str(tmp_path),
    )
    ops, _ = index.ops(lambda p: "/f/Show - S01E01 - One.mkv")

    assert ops == [
        {"old_path": str(tmp_path / "ep1.en.srt"), "new_path": "/f/Show - S01E01 - One.en.srt"}
    ]
