"""The shared reader that turns raw embedded date tags into one content date."""

from datetime import UTC, datetime, timedelta

import pytest

from app.services.date_reader import CONTAINER_CREATION_TAGS, collect, content_date, parse_date


def _utc(*args) -> float:
    return datetime(*args, tzinfo=UTC).timestamp()


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("2019-03-04T05:06:07Z", _utc(2019, 3, 4, 5, 6, 7)),
        ("2019-03-04T05:06:07.000000Z", _utc(2019, 3, 4, 5, 6, 7)),
        ("2019-03-04T07:06:07+02:00", _utc(2019, 3, 4, 5, 6, 7)),
        ("2019:03:04 05:06:07", _utc(2019, 3, 4, 5, 6, 7)),
        ("2019-03-04 05:06", _utc(2019, 3, 4, 5, 6)),
        ("2019-03-04 05:06:07", _utc(2019, 3, 4, 5, 6, 7)),
        ("20190304", _utc(2019, 3, 4, 12)),
        ("2019-03-04", _utc(2019, 3, 4, 12)),
        ("2019", _utc(2019, 7, 1, 12)),
        ("UTC 2019-03-04 05:06:07", _utc(2019, 3, 4, 5, 6, 7)),
        ("2019-03-04 05:06:07 +0000", _utc(2019, 3, 4, 5, 6, 7)),
        (20190304, _utc(2019, 3, 4, 12)),
        ("2019-03", _utc(2019, 3, 15, 12)),  # ID3v2.4 year-month
        ("2019-03-04T05", _utc(2019, 3, 4, 5)),  # ID3v2.4 hour precision
        ("2019-03-04T05:06", _utc(2019, 3, 4, 5, 6)),
        ("2019-03-04T10:06:07+05", _utc(2019, 3, 4, 5, 6, 7)),  # an offset of whole hours
        ("2019-03-04T05:06:07-0530", _utc(2019, 3, 4, 10, 36, 7)),
        ("2019/03/04", _utc(2019, 3, 4, 12)),
        ("2019/03/04 05:06:07", _utc(2019, 3, 4, 5, 6, 7)),
        ("Mon, 04 Mar 2019 05:06:07 GMT", _utc(2019, 3, 4, 5, 6, 7)),  # the PNG standard's form
        ("Mon, 04 Mar 2019 07:06:07 +0200", _utc(2019, 3, 4, 5, 6, 7)),
    ],
)
def test_parse_date_accepts_every_form(raw, expected):
    assert parse_date(raw) == expected


def test_offset_and_naive_forms_of_one_instant_agree():
    assert parse_date("2019-03-04T05:06:07+00:00") == parse_date("2019-03-04 05:06:07")


@pytest.mark.parametrize(
    "raw",
    [
        "0000:00:00 00:00:00",
        "0000-00-00",
        "1970-01-01T00:00:00Z",
        "1904-01-01T00:00:00Z",
        "08:00:55",
        "0",
        "",
        "abc",
        "Mon, 04 Foo 2019 05:06:07 GMT",  # looks like the PNG form but is not a date
        "2019-03-04T25",  # hour 25
        None,
    ],
)
def test_parse_date_rejects_junk(raw):
    assert parse_date(raw) is None


def test_parse_date_rejects_a_date_in_the_future():
    soon = datetime.now(UTC) + timedelta(days=3)
    assert parse_date(soon.isoformat()) is None


def test_content_date_takes_the_oldest_valid_creation_date():
    assert content_date(["20190304", "2018-01-02T00:00:00Z"]) == _utc(2018, 1, 2)


def test_content_date_skips_junk_when_picking_the_oldest():
    assert content_date(["0000:00:00 00:00:00", "2019-03-04T05:06:07Z"]) == _utc(
        2019, 3, 4, 5, 6, 7
    )


def test_content_date_falls_back_to_the_modify_tier():
    assert content_date(["0000:00:00 00:00:00"], ["2019:03:04 05:06:07"]) == _utc(
        2019, 3, 4, 5, 6, 7
    )


def test_content_date_prefers_creation_over_an_older_modify_date():
    assert content_date(["2019-03-04"], ["2001-01-01"]) == _utc(2019, 3, 4, 12)


def test_content_date_is_none_without_a_valid_date():
    assert content_date(["0000:00:00 00:00:00"]) is None
    assert content_date([]) is None


def test_collect_matches_keys_case_insensitively_and_skips_the_rest():
    tags = {"DATE": "20190304", "Title": "x"}
    assert collect(tags, ("date",)) == ["20190304"]
    assert collect(None, ("date",)) == []


def test_container_tag_names_cover_the_known_creation_tags():
    for name in ("creation_time", "date", "encoded_date", "date_recorded", "originaldate"):
        assert name in CONTAINER_CREATION_TAGS
