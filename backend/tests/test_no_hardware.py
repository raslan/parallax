import subprocess

from app.services import compressor, encoder, gpu_pool, upscale_runtime


def test_the_suite_never_picks_a_gpu_encoder():
    for codec in ("h264", "hevc", "av1"):
        assert not compressor._resolve_encoder(codec).endswith(("_nvenc", "_qsv", "_vaapi", "_amf"))
    assert encoder.get_encoder_family() == "software"
    assert gpu_pool.detect_gpus() == []
    assert upscale_runtime.gpu_available() is False


def test_a_listing_that_advertises_nvenc_still_resolves_to_software(monkeypatch):
    listed = "V....D h264_nvenc\nV....D hevc_nvenc\nV....D libx264\nV....D libx265\n"

    def run(cmd, **kw):
        if "-encoders" in cmd:
            return subprocess.CompletedProcess(cmd, 0, stdout=listed)
        raise AssertionError(f"a test encode reached the real tool: {cmd}")

    monkeypatch.setattr(encoder.subprocess, "run", run)
    assert compressor._resolve_encoder("h264") == "libx264"
    assert compressor._resolve_encoder("hevc") == "libx265"
