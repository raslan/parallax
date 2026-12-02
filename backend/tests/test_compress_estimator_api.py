def test_estimator_route_serves_constants_and_families(client, monkeypatch):
    import app.services.encoder as enc

    monkeypatch.setattr(
        enc, "_get_encoders", lambda: {"h264": "libx264", "hevc": "hevc_qsv", "av1": "libsvtav1"}
    )
    r = client.get("/api/compress/estimator")
    assert r.status_code == 200
    body = r.json()
    assert set(body["families"]) == {"h264", "hevc", "av1"}
    assert body["families"]["hevc"] == "qsv"
    assert body["constants"]["profiles"]["qsv"]["multiplier"] == 1.48


def test_estimator_route_needs_sign_in(anon_client):
    assert anon_client.get("/api/compress/estimator").status_code == 401
