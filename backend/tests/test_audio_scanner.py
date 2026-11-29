import shutil
import subprocess
from datetime import UTC, datetime
from unittest.mock import patch

import pytest

from app.services import audio_scanner
from tests.media_fakes import audio_probe


def test_probe_audio_metadata_prefers_embedded_date_over_mtime():
    fake_probe = {
        "format": {
            "duration": "212.5",
            "size": "3400000",
            "bit_rate": "128000",
            "tags": {"creation_time": "2019-05-01T00:00:00.000000Z"},
        },
        "streams": [
            {
                "codec_name": "mp3",
                "sample_rate": "44100",
                "channels": 2,
                "channel_layout": "stereo",
                "bit_rate": "128000",
            }
        ],
    }
    with (
        patch.object(audio_scanner, "probe_audio", return_value=fake_probe),
        patch("os.path.getmtime", return_value=1_700_000_000.0),
        patch("os.stat") as st,
    ):
        st.return_value.st_size = 3_400_000
        meta = audio_scanner.probe_audio_metadata("/x/song.mp3")

    assert meta["probe_ok"] is True
    assert meta["codec_name"] == "mp3"
    assert meta["sample_rate"] == 44100
    assert meta["channels"] == 2
    assert meta["channel_layout"] == "stereo"
    assert meta["bitrate"] == 128000
    assert meta["file_mtime"] == 1_700_000_000.0
    # embedded 2019 date wins over the 2023 mtime
    assert meta["file_date"] < meta["file_mtime"]


def test_probe_audio_metadata_falls_back_to_mtime_when_no_tag():
    fake_probe = {"format": {"duration": "10", "size": "1000"}, "streams": [{"codec_name": "opus"}]}
    with (
        patch.object(audio_scanner, "probe_audio", return_value=fake_probe),
        patch("os.path.getmtime", return_value=1_600_000_000.0),
        patch("os.stat") as st,
    ):
        st.return_value.st_size = 1000
        meta = audio_scanner.probe_audio_metadata("/x/a.opus")
    assert meta["file_date"] == meta["file_mtime"] == 1_600_000_000.0


def test_audio_scan_ignores_quarantine_folder(tmp_path):
    (tmp_path / "a.mp3").write_bytes(b"x")
    quarantine = tmp_path / "_quarantine"
    quarantine.mkdir()
    (quarantine / "b.mp3").write_bytes(b"x")
    assert audio_scanner._find_audio_files(str(tmp_path)) == [str(tmp_path / "a.mp3")]


def test_find_audio_files_skips_originals(tmp_path):
    (tmp_path / "a.mp3").write_bytes(b"x")
    (tmp_path / "b.txt").write_bytes(b"x")
    orig = tmp_path / "_originals"
    orig.mkdir()
    (orig / "old.mp3").write_bytes(b"x")
    found = audio_scanner._find_audio_files(str(tmp_path))
    assert found == [str(tmp_path / "a.mp3")]


# --- every date form --------------------------------------------------------


def _utc(*args) -> float:
    return datetime(*args, tzinfo=UTC).timestamp()


def _audio_file(tmp_path, audio_probes, **probe):
    path = tmp_path / "a.mp3"
    path.write_bytes(b"x")
    audio_probes[str(path)] = audio_probe(**probe)
    return str(path)


def test_audio_date_tag_with_a_time_is_read(tmp_path, audio_probes):
    p = _audio_file(tmp_path, audio_probes, tags={"date": "2019-03-04 05:06"})
    assert audio_scanner.probe_audio_metadata(p)["file_date"] == _utc(2019, 3, 4, 5, 6)


def test_audio_bare_year_tag_reads_as_the_middle_of_that_year(tmp_path, audio_probes):
    p = _audio_file(tmp_path, audio_probes, tags={"date": "2019"})
    assert audio_scanner.probe_audio_metadata(p)["file_date"] == _utc(2019, 7, 1, 12)


def test_audio_time_only_creation_time_is_junk_and_falls_back_to_mtime(tmp_path, audio_probes):
    p = _audio_file(tmp_path, audio_probes, tags={"creation_time": "08:00:55"})
    meta = audio_scanner.probe_audio_metadata(p)
    assert meta["file_date"] == meta["file_mtime"]


def test_audio_time_reference_is_not_a_date(tmp_path, audio_probes):
    p = _audio_file(tmp_path, audio_probes, tags={"time_reference": "0"})
    meta = audio_scanner.probe_audio_metadata(p)
    assert meta["file_date"] == meta["file_mtime"]


def test_audio_oldest_of_creation_time_and_date_wins(tmp_path, audio_probes):
    p = _audio_file(
        tmp_path,
        audio_probes,
        tags={"creation_time": "2020-01-02T00:00:00Z", "date": "2018-05-06"},
    )
    assert audio_scanner.probe_audio_metadata(p)["file_date"] == _utc(2018, 5, 6, 12)


def test_audio_date_on_the_stream_is_read(tmp_path, audio_probes):
    p = _audio_file(tmp_path, audio_probes, stream_tags={"creation_time": "2017-05-06T07:08:09Z"})
    assert audio_scanner.probe_audio_metadata(p)["file_date"] == _utc(2017, 5, 6, 7, 8, 9)


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")
def test_the_real_probe_reads_an_audio_date_tag(tmp_path):
    path = tmp_path / "a.mp3"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=d=1", "-metadata",
         "date=2019-03-04", str(path)],
        check=True,
    )  # fmt: skip
    meta = audio_scanner.probe_audio_metadata(str(path))
    assert meta["file_date"] == _utc(2019, 3, 4, 12)
