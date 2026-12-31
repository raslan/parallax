import json

from app.services import retry_cpu as rc


def test_mark_gpu_failed_round_trips_and_dedupes():
    out = rc.mark_gpu_failed({"codec": "hevc"}, ["/b.mkv", "/a.mkv", "/a.mkv"])
    assert out == {"codec": "hevc", "gpu_failed": ["/a.mkv", "/b.mkv"]}
    assert rc.gpu_failed_paths(json.dumps(out)) == ["/a.mkv", "/b.mkv"]
    assert rc.mark_gpu_failed(out, []) == {"codec": "hevc"}
    original = {"codec": "hevc"}
    rc.mark_gpu_failed(original, ["/x.mkv"])
    assert original == {"codec": "hevc"}


def test_gpu_failed_paths_tolerates_junk():
    assert rc.gpu_failed_paths(None) == []
    assert rc.gpu_failed_paths("") == []
    assert rc.gpu_failed_paths("not json") == []
    assert rc.gpu_failed_paths(json.dumps([1, 2])) == []
    assert rc.gpu_failed_paths(json.dumps({"gpu_failed": "nope"})) == []
    assert rc.gpu_failed_paths(json.dumps({"gpu_failed": ["/a.mkv", 3, None]})) == ["/a.mkv"]
    assert rc.gpu_failed_paths({"gpu_failed": ["/b.mkv"]}) == ["/b.mkv"]


def test_gpu_failure_message_carries_the_prefix():
    assert rc.gpu_failure_message("boom") == "GPU encode failed: boom"
    assert rc.gpu_failure_message(None).startswith(rc.GPU_FAILED_PREFIX)
