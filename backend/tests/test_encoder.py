from app.services import encoder as enc


def test_codec_for_source_follows_the_efficiency_tier():
    assert [enc.codec_for_source(c) for c in ("hevc", "av1", "vp9", "HEVC")] == [
        "hevc",
        "hevc",
        "hevc",
        "hevc",
    ]
    assert [enc.codec_for_source(c) for c in ("h264", "mpeg4", "wmv2", None)] == [
        "h264",
        "h264",
        "h264",
        "h264",
    ]


def test_encoder_for_codec_uses_the_target_codec(monkeypatch):
    monkeypatch.setattr(
        enc, "_encoders", {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}
    )
    assert enc.encoder_for_codec("vp9") == "libx265"
    assert enc.encoder_for_codec("h264") == "libx264"
