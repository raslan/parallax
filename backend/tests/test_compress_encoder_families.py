def test_encoder_families_route_names_the_family_each_codec_resolves_to(client, monkeypatch):
    import app.services.encoder as enc

    monkeypatch.setattr(
        enc, "_get_encoders", lambda: {"h264": "libx264", "hevc": "hevc_qsv", "av1": "libsvtav1"}
    )
    r = client.get("/api/compress/encoder-families")
    assert r.status_code == 200
    assert r.json() == {"h264": "software", "hevc": "qsv", "av1": "software"}


def test_encoder_families_route_needs_sign_in(anon_client):
    assert anon_client.get("/api/compress/encoder-families").status_code == 401
