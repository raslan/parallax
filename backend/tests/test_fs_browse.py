def test_scanned_only_leaves_out_folders_a_scan_skips(client, tmp_path):
    for name in ("Shows", "_originals", "_quarantine", ".hidden"):
        (tmp_path / name).mkdir()
    url = f"/api/fs/browse?path={tmp_path}"

    assert client.get(url).json()["dirs"] == ["Shows", "_originals", "_quarantine"]
    assert client.get(f"{url}&scanned_only=true").json()["dirs"] == ["Shows"]
