from app.services import audio_compressor as ac


def test_already_at_target_covers_own_vbr_output():
    assert ac.is_already_at_target("opus", 134_000, "opus", 128)
    assert ac.is_already_at_target("opus", 128_000, "opus", 128)
    assert not ac.is_already_at_target("opus", 175_000, "opus", 128)


def test_already_at_target_is_strict_across_codecs():
    assert not ac.is_already_at_target("mp3", 134_000, "opus", 128)
    assert ac.is_already_at_target("mp3", 128_000, "opus", 128)
    assert ac.is_already_at_target("mp3", 96_000, "opus", 128)


def test_already_at_target_unknown_bitrate_is_not_skipped():
    assert not ac.is_already_at_target("opus", None, "opus", 128)
    assert not ac.is_already_at_target(None, 0, "opus", 128)


def test_build_cmd_preserves_metadata_and_drops_video():
    cmd = ac._build_audio_cmd("/in.mp3", "/out.opus", "libopus", 96)
    s = " ".join(cmd)
    assert "-map_metadata 0" in s
    assert "-map_metadata:s:a 0" in s
    assert "-map_chapters 0" in s
    assert "-vn" in s
    assert "-b:a 96k" in s
    assert "-c:a libopus" in s
