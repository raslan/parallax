def test_is_nudenet_downloaded_bundled():
    from app.services.model_manager import is_nudenet_downloaded

    assert is_nudenet_downloaded("320n") is True
