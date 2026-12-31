import pytest
from sqlalchemy.orm import sessionmaker

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary


def _library(engine, tmp_path, files: dict[str, tuple[str, int | None]]):
    db = sessionmaker(bind=engine)()
    lib = AudioLibrary(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()
    rows = {
        name: AudioFile(
            library_id=lib.id,
            path=str(tmp_path / name),
            filename=name,
            extension="." + name.rsplit(".", 1)[1],
            size=1000,
            codec_name=codec,
            bitrate=bitrate,
        )
        for name, (codec, bitrate) in files.items()
    }
    db.add_all(rows.values())
    db.commit()
    result = lib.id, {name: row.id for name, row in rows.items()}
    db.close()
    return result


def test_above_target_lists_only_files_the_job_would_compress(client, engine, tmp_path):
    library_id, ids = _library(
        engine,
        tmp_path,
        {
            "big.mp3": ("mp3", 320_000),
            "small.mp3": ("mp3", 96_000),
            "own.opus": ("opus", 140_000),
            "loud.opus": ("opus", 200_000),
            "unknown.mp3": ("mp3", None),
        },
    )

    r = client.get(
        f"/api/audio-compress/above-target?library_id={library_id}&codec=opus&bitrate=128"
    )

    assert r.status_code == 200
    assert sorted(r.json()["file_ids"]) == sorted([ids["big.mp3"], ids["loud.opus"]])
    assert r.json()["same_codec_headroom_pct"] == 15
    assert sorted(r.json()["skip_ids"]) == sorted([ids["small.mp3"], ids["own.opus"]])


@pytest.mark.media
@pytest.mark.parametrize(("codec", "bitrate"), [("flac", 128), ("opus", 8), ("mp3", 9000)])
def test_start_rejects_a_codec_or_bitrate_outside_the_offer(
    client, engine, tmp_path, codec, bitrate
):
    _, ids = _library(engine, tmp_path, {"a.mp3": ("mp3", 320_000)})

    r = client.post(
        "/api/audio-compress/start",
        json={"file_ids": [ids["a.mp3"]], "codec": codec, "bitrate": bitrate},
    )

    assert r.status_code == 422
