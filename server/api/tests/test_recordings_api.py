from datetime import datetime
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from pantau.cameras import CameraPatch
from pantau.catalog import Record
from pantau.main import Settings, create_app
from pantau.signing import sign_recording
from tests.fakes import FakeSource
from tests.test_app import ENV, _fb

SECRET = "rahasia-internal"
JKT = ZoneInfo("Asia/Jakarta")
NOW = datetime(2026, 12, 17, 12, 0, tzinfo=JKT).timestamp()
CHAT = 100


def at(h, m, s=0, day=17):
    return datetime(2026, 12, day, h, m, s, tzinfo=JKT).timestamp()


def bearer(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture
def env(tmp_path):
    app = create_app(
        Settings(data_dir=tmp_path, internal_secret=SECRET), env=ENV, start_background=False,
        firebase=_fb(), clock=lambda: NOW,
    )
    with TestClient(app) as c:
        store, catalog, scanner = c.app.state.store, c.app.state.catalog, c.app.state.scanner
        store.update("musholla-depan", CameraPatch(telegram_topic=2))
        store.update("rumah-depan", CameraPatch(telegram_topic=5))
        catalog.set_state("chat_id", str(CHAT))
        catalog.add([
            Record(1, 2, "photo", at(9, 0), "person"),
            Record(2, 2, "video", at(9, 1), "person", duration=50),
            Record(3, 2, "photo", at(10, 30), "car"),
            Record(4, 5, "photo", at(11, 0), "person"),
            Record(5, 9, "photo", at(11, 5), "person"),  # topik tak dipetakan
            Record(6, 2, "photo", at(10, 0, day=15), "cat"),
        ])
        scanner.source = FakeSource()
        scanner.topics = {2: "Musholla Depan", 5: "Rumah Pintu", 9: "Rumah Ruang Tamu"}
        yield c


def test_list_public_camera_events_with_signed_urls(env):
    r = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"})
    assert r.status_code == 200
    body = r.json()
    assert body["mapped"] is True and body["camera"] == "musholla-depan" and body["date"] == "2026-12-17"
    assert body["scan"] == {"state": "disconnected", "backfillDone": False}
    events = body["events"]
    assert [e["label"] for e in events] == ["car", "person"]
    assert events[0]["video"] is None and events[0]["thumb"] and events[0]["photo"]
    first = events[1]
    assert first["duration"] == 50
    assert first["at"] == "2026-12-17T02:00:00+00:00"
    media = env.get(first["video"])
    assert media.status_code == 200 and media.content == b"isi-media"
    assert media.headers["content-type"] == "video/mp4"
    assert env.app.state.scanner.source.downloads == [(2, "full")]
    thumb = env.get(first["thumb"])
    assert thumb.headers["content-type"] == "image/jpeg"
    assert (1, "thumb") in env.app.state.scanner.source.downloads


def test_list_locked_camera_hidden_from_public_and_unpermitted_user(env):
    q = {"camera": "rumah-depan", "date": "2026-12-17"}
    assert env.get("/api/recordings", params=q).status_code == 404
    assert env.get("/api/recordings", params=q, headers=bearer("t-adik")).status_code == 404
    r = env.get("/api/recordings", params=q, headers=bearer("t-ayah"))
    assert r.status_code == 200 and len(r.json()["events"]) == 1
    missing = env.get("/api/recordings", params={"camera": "tidak-ada", "date": "2026-12-17"})
    assert missing.status_code == 404 and missing.json() == env.get("/api/recordings", params=q).json()


def test_list_unmapped_camera_returns_mapped_false(env):
    env.app.state.store.update("musholla-depan", CameraPatch(telegram_topic=None))
    body = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()
    assert body["mapped"] is False and body["events"] == []


@pytest.mark.parametrize("day", ["17-12-2026", "2026-02-30", "", "kemarin"])
def test_list_bad_date_422(env, day):
    r = env.get("/api/recordings", params={"camera": "musholla-depan", "date": day})
    assert r.status_code == 422 and r.json()["detail"] == "Tanggal tidak valid"


def _query(url):
    q = parse_qs(urlparse(url).query)
    return q["exp"][0], q["sig"][0]


def test_media_rejects_bad_or_foreign_signature(env):
    def get(mid, qs):
        return env.get(f"/api/recordings/media/{mid}?v=full&{qs}")

    foreign = sign_recording(CHAT + 1, "rumah-depan", 4, SECRET, NOW)
    responses = [
        get(4, foreign),
        env.get("/api/recordings/media/4"),
        get(4, sign_recording(CHAT, "rumah-depan", 4, SECRET, NOW - 10_000)),
        get(999, sign_recording(CHAT, "musholla-depan", 999, SECRET, NOW)),
        get(5, sign_recording(CHAT, "musholla-depan", 5, SECRET, NOW)),  # topik tak dipetakan
    ]
    assert [r.status_code for r in responses] == [404] * 5
    assert len({r.content for r in responses}) == 1
    assert env.app.state.scanner.source.downloads == []


def test_media_404_after_topic_unmapped(env):
    url = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()["events"][1]["video"]
    env.app.state.store.update("musholla-depan", CameraPatch(telegram_topic=None))
    assert env.get(url).status_code == 404


def test_media_range_request(env):
    url = f"/api/recordings/media/2?v=full&{sign_recording(CHAT, "musholla-depan", 2, SECRET, NOW)}"
    r = env.get(url, headers={"Range": "bytes=0-3"})
    assert r.status_code == 206 and r.content == b"isi-"


def test_media_503_when_disconnected_and_not_cached(env):
    env.app.state.scanner.source = None
    r = env.get(f"/api/recordings/media/2?v=full&{sign_recording(CHAT, "musholla-depan", 2, SECRET, NOW)}")
    assert r.status_code == 503 and r.json()["detail"] == "Penyimpanan rekaman belum tersambung"


def test_media_cached_served_while_disconnected(env):
    url = f"/api/recordings/media/2?v=full&{sign_recording(CHAT, "musholla-depan", 2, SECRET, NOW)}"
    assert env.get(url).status_code == 200
    env.app.state.scanner.source = None
    assert env.get(url).content == b"isi-media"


def test_media_502_on_fetch_error(env):
    env.app.state.scanner.source.download_error = ConnectionError("putus")
    r = env.get(f"/api/recordings/media/2?v=full&{sign_recording(CHAT, "musholla-depan", 2, SECRET, NOW)}")
    assert r.status_code == 502 and r.json()["detail"] == "Gagal mengambil dari penyimpanan, coba lagi"


def test_media_progress_uses_same_signature_and_reports_cache_state(env):
    qs = sign_recording(CHAT, "musholla-depan", 2, SECRET, NOW)
    r = env.get(f"/api/recordings/media/2/progress?v=full&{qs}")
    assert r.status_code == 200 and r.json() == {"state": "idle", "received": 0, "total": 0}
    assert r.headers["cache-control"] == "no-store"
    assert env.app.state.scanner.source.downloads == []  # menanyakan progres tidak memicu unduhan
    env.get(f"/api/recordings/media/2?v=full&{qs}")
    assert env.get(f"/api/recordings/media/2/progress?v=full&{qs}").json()["state"] == "ready"


def test_media_progress_rejects_bad_signature(env):
    foreign = sign_recording(CHAT, "rumah-depan", 2, SECRET, NOW)
    assert env.get(f"/api/recordings/media/2/progress?v=full&{foreign}").status_code == 404
    assert env.get("/api/recordings/media/2/progress").status_code == 404


def test_no_secret_means_no_media_urls(tmp_path):
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, clock=lambda: NOW)
    with TestClient(app) as c:
        c.app.state.store.update("musholla-depan", CameraPatch(telegram_topic=2))
        c.app.state.catalog.set_state("chat_id", str(CHAT))
        c.app.state.catalog.add([Record(1, 2, "photo", at(9, 0), "person")])
        [e] = c.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()["events"]
        assert e["photo"] is None and e["thumb"] is None


def test_summary_counts_only_visible_cameras(env):
    public = env.get("/api/recordings/summary").json()
    assert public["connected"] is True
    assert (public["today"], public["week"]) == (2, 3)
    assert [x["cameraId"] for x in public["latest"]] == ["musholla-depan", "musholla-depan", "musholla-depan"]
    assert public["latest"][0]["date"] == "2026-12-17" and public["latest"][0]["cameraName"] == "Musholla depan"
    assert public["latest"][0]["thumb"].startswith("/api/recordings/media/3?v=thumb&")
    admin = env.get("/api/recordings/summary", headers=bearer("t-ibu")).json()
    assert (admin["today"], admin["week"]) == (3, 4)
    assert admin["latest"][0]["cameraId"] == "rumah-depan"


def test_summary_counts_per_camera_per_day(env):
    days = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]
    public = env.get("/api/recordings/summary").json()
    assert public["days"] == days
    assert public["cameras"] == [
        {"id": "musholla-depan", "name": "Musholla depan", "today": 2, "week": 3, "daily": [0, 0, 0, 0, 1, 0, 2]},
    ]
    admin = env.get("/api/recordings/summary", headers=bearer("t-ibu")).json()
    assert [c["id"] for c in admin["cameras"]] == ["musholla-depan", "rumah-depan"]
    assert admin["cameras"][1] == {"id": "rumah-depan", "name": "Rumah depan", "today": 1, "week": 1, "daily": [0, 0, 0, 0, 0, 0, 1]}


def test_summary_not_connected(tmp_path):
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, clock=lambda: NOW)
    with TestClient(app) as c:
        assert c.get("/api/recordings/summary").json() == {
            "connected": False, "today": 0, "week": 0, "latest": [], "days": [], "cameras": [],
        }


def test_admin_status_lists_unmapped_topics(env):
    env.app.state.catalog.bump_state("skipped_non_bot")
    env.app.state.catalog.set_state("chat_title", "CCTV Rumah")
    r = env.get("/api/admin/recordings", headers=bearer("t-ibu"))
    assert r.status_code == 200
    body = r.json()
    assert body["group"] == "CCTV Rumah" and body["count"] == 6 and body["skippedNonBot"] == 1
    assert body["state"] == "disconnected" and body["backfillDone"] is False
    assert body["oldest"] == "2026-12-15T03:00:00+00:00"
    assert body["topics"] == [
        {"id": 2, "title": "Musholla Depan", "cameraId": "musholla-depan", "cameraName": "Musholla depan", "count": 4},
        {"id": 5, "title": "Rumah Pintu", "cameraId": "rumah-depan", "cameraName": "Rumah depan", "count": 1},
        {"id": 9, "title": "Rumah Ruang Tamu", "cameraId": None, "cameraName": None, "count": 1},
    ]


def test_admin_status_includes_topics_only_in_catalog(env):
    env.app.state.scanner.topics = {}
    titles = [t["title"] for t in env.get("/api/admin/recordings", headers=bearer("t-ibu")).json()["topics"]]
    assert titles == ["Topik 2", "Topik 5", "Topik 9"]


def test_admin_status_requires_admin(env):
    assert env.get("/api/admin/recordings", headers=bearer("t-ayah")).status_code == 403
    assert env.get("/api/admin/recordings").status_code == 401


def test_long_clip_across_midnight_shows_once_on_photo_day(env):
    catalog = env.app.state.catalog
    catalog.add([
        Record(20, 2, "photo", at(23, 45, day=17), "car"),
        Record(21, 2, "video", at(0, 6, day=18), "car", duration=20 * 60),
    ])
    day17 = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()["events"]
    day18 = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-18"}).json()["events"]
    late = [e for e in day17 if e["label"] == "car" and e["video"]]
    assert len(late) == 1 and late[0]["duration"] == 1200
    assert day18 == []


def test_media_404_after_topic_moved_to_other_camera(env):
    url = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()["events"][1]["video"]
    store = env.app.state.store
    store.update("musholla-depan", CameraPatch(telegram_topic=None))
    store.update("rumah-depan", CameraPatch(telegram_topic=2))
    assert env.get(url).status_code == 404


def test_days_lists_dates_with_events(env):
    r = env.get("/api/recordings/days", params={"camera": "musholla-depan", "month": "2026-12"})
    assert r.status_code == 200
    assert r.json() == {"camera": "musholla-depan", "month": "2026-12", "days": ["2026-12-15", "2026-12-17"]}


def test_days_cached_until_catalog_changes(env, monkeypatch):
    params = {"camera": "musholla-depan", "month": "2026-12"}
    catalog = env.app.state.catalog
    calls = []
    real = catalog.in_range
    monkeypatch.setattr(catalog, "in_range", lambda *a: calls.append(a) or real(*a))
    env.get("/api/recordings/days", params=params)
    env.get("/api/recordings/days", params=params)
    assert len(calls) == 1
    catalog.add([Record(7, 2, "photo", at(8, 0, day=20), "person")])
    assert env.get("/api/recordings/days", params=params).json()["days"] == ["2026-12-15", "2026-12-17", "2026-12-20"]
    assert len(calls) == 2


def test_days_hidden_camera_and_bad_month(env):
    assert env.get("/api/recordings/days", params={"camera": "rumah-depan", "month": "2026-12"}).status_code == 404
    for bad in ["2026-13", "x", "", "0000-01", "9999-12"]:
        r = env.get("/api/recordings/days", params={"camera": "musholla-depan", "month": bad})
        assert r.status_code == 422 and r.json()["detail"] == "Bulan tidak valid"
    env.app.state.store.update("musholla-depan", CameraPatch(telegram_topic=None))
    r = env.get("/api/recordings/days", params={"camera": "musholla-depan", "month": "2026-12"})
    assert r.json()["days"] == []


def _video_url(env):
    events = env.get("/api/recordings", params={"camera": "musholla-depan", "date": "2026-12-17"}).json()["events"]
    return next(e["video"] for e in events if e["video"])


def test_video_plays_while_still_downloading(env):
    import threading

    source = env.app.state.scanner.source
    source.content, source.hold = b"0123456789", threading.Event()
    url = _video_url(env)
    r = env.get(url, headers={"Range": "bytes=0-4"})
    assert r.status_code == 206 and r.content == b"01234"
    assert r.headers["content-range"] == "bytes 0-4/10"
    assert r.headers["accept-ranges"] == "bytes" and r.headers["content-type"] == "video/mp4"
    assert env.get(url.replace("/media/2?", "/media/2/progress?")).json()["state"] == "downloading"
    source.hold.set()
    full = env.get(url)
    assert full.status_code == 200 and full.content == b"0123456789"
    assert source.downloads == [(2, "full")]


def test_video_range_beyond_end_is_416(env):
    import threading

    source = env.app.state.scanner.source
    source.content, source.hold = b"0123456789", threading.Event()
    r = env.get(_video_url(env), headers={"Range": "bytes=10-"})
    assert r.status_code == 416 and r.headers["content-range"] == "bytes */10"
    source.hold.set()


@pytest.mark.parametrize(("header", "expected"), [
    (None, None),
    ("bytes=0-", (0, 9)),
    ("bytes=2-4", (2, 4)),
    ("bytes=5-99", (5, 9)),
    ("bytes=-3", (7, 9)),
    ("bytes=10-", False),
    ("bytes=4-2", False),
    ("items=0-1", None),
])
def test_byte_range(header, expected):
    from pantau.recordings_api import _byte_range
    assert _byte_range(header, 10) == expected
