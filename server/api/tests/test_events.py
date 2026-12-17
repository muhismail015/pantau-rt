from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pantau.catalog import Record
from pantau.events import day_bounds, events_for_day, pair_events, parse_label

JKT = ZoneInfo("Asia/Jakarta")
_ids = iter(range(1, 10_000))


def photo(t, label="person"):
    return Record(next(_ids), 2, "photo", t, label)


def video(t, duration=10.0, label="person"):
    return Record(next(_ids), 2, "video", t, label, duration=duration)


def test_parse_label_photo_and_video_captions():
    assert parse_label("🚨📸 Peringatan: Terdeteksi person di mushola_depan!") == "person"
    assert parse_label("🎥 Rekaman Video: Event car di rumah_gerbang") == "car"
    assert parse_label("halo") is None


def test_pairs_photo_with_video_within_window():
    p, v = photo(1000), video(1100, duration=60)
    [e] = pair_events("cam", [p, v])
    assert (e.photo, e.video, e.at, e.label, e.camera_id) == (p, v, 1000, "person", "cam")


def test_long_event_still_pairs_by_clip_start():
    p, v = photo(1000), video(1600, duration=590)
    assert len(pair_events("cam", [p, v])) == 1


def test_outside_window_gives_two_events():
    assert len(pair_events("cam", [photo(1000), video(1400, duration=10)])) == 2


def test_label_mismatch_not_paired():
    assert len(pair_events("cam", [photo(1000, "person"), video(1050, label="car")])) == 2


def test_none_label_pairs():
    [e] = pair_events("cam", [photo(1000, None), video(1050, label="car")])
    assert e.label == "car"


def test_photo_after_video_not_paired():
    assert len(pair_events("cam", [video(1000), photo(1001)])) == 2


def test_each_photo_used_once():
    p, v1, v2 = photo(1000), video(1040), video(1060)
    events = pair_events("cam", [p, v1, v2])
    assert len(events) == 2
    paired = [e for e in events if e.photo is not None]
    assert len(paired) == 1 and paired[0].video == v1


def test_newest_first():
    events = pair_events("cam", [photo(10), photo(5000), photo(300)])
    assert [e.at for e in events] == [5000, 300, 10]


def test_day_bounds_jakarta():
    assert day_bounds(date(2026, 12, 17), JKT) == (
        datetime(2026, 12, 16, 17, tzinfo=UTC).timestamp(),
        datetime(2026, 12, 17, 17, tzinfo=UTC).timestamp(),
    )


def test_event_near_midnight_belongs_to_photo_day():
    p = photo(datetime(2026, 12, 17, 23, 59, 30, tzinfo=JKT).timestamp())
    v = video(datetime(2026, 12, 18, 0, 1, 10, tzinfo=JKT).timestamp(), duration=30)
    [e] = events_for_day("cam", [p, v], date(2026, 12, 17), JKT)
    assert e.photo == p and e.video == v
    assert events_for_day("cam", [p, v], date(2026, 12, 18), JKT) == []


def test_pairing_a_month_of_records_is_fast():
    import time as _time

    records = []
    for i in range(20_000):
        t = 1_000_000.0 + i * 60
        records.append(Record(2 * i, 2, "photo", t, "person"))
        records.append(Record(2 * i + 1, 2, "video", t + 30, "person", duration=20))
    started = _time.perf_counter()
    events = pair_events("cam", records)
    assert _time.perf_counter() - started < 2
    assert len(events) == 20_000 and all(e.photo and e.video for e in events)
