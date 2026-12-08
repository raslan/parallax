import pytest

ENDPOINTS = [
    "/api/libraries/999999/find-duplicates",
    "/api/audio-libraries/999999/find-duplicates",
]

ACCEPTED = [
    {"audio_similarity": 0.65},
    {"audio_similarity": 0.95},
    {"audio_min_stretch": 0},
    {"audio_min_stretch": 3600},
    {},
]

REJECTED = [
    {"audio_similarity": 0.64},
    {"audio_similarity": 0.5},
    {"audio_similarity": 0.96},
    {"audio_min_stretch": -1},
    {"audio_min_stretch": 3601},
]


@pytest.mark.parametrize("url", ENDPOINTS)
def test_the_range_of_each_dial_is_enforced(client, url):
    for body in ACCEPTED:
        assert client.post(url, json=body).status_code == 404, body
    for body in REJECTED:
        assert client.post(url, json=body).status_code == 422, body
