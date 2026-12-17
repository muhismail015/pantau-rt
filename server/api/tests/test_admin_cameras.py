import asyncio

import pytest
from fastapi.testclient import TestClient

from pantau.cameras import Camera, CameraNotFound, CameraStore, slugify_id
from pantau.firebase import FirebaseServices
from pantau.main import Settings, create_app
from pantau.probe import ProbeResult
from tests.fakes import ADIK, AYAH, IBU, TOKENS, FakeAccounts, FakeDirectory, FakeVerifier
from tests.test_app import ENV

ADMIN = {"Authorization": "Bearer t-ibu"}
URL = "rtsp://admin:SECRETPW@192.168.1.9:554/h264"


def test_slugify_id():
    assert slugify_id("Teras Belakang", set()) == "teras-belakang"
    assert slugify_id("Teras Belakang", {"teras-belakang"}) == "teras-belakang-2"
    assert slugify_id("Teras Belakang", {"teras-belakang", "teras-belakang-2"}) == "teras-belakang-3"
    assert slugify_id("!!!", set()) == "kamera"
    assert slugify_id("  Gerbang_Utama (2) ", set()) == "gerbang-utama-2"


def test_add_and_delete_store(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/a", order=4)])
    added = s.add(Camera(id="b", name="B", main_url="rtsp://h/b"))
    assert added.order == 5 and [c.id for c in s.all()] == ["a", "b"]
    s.delete("a")
    assert [c.id for c in s.all()] == ["b"]
    with pytest.raises(CameraNotFound):
        s.delete("a")
    reloaded = CameraStore(tmp_path / "c.json")
    reloaded.load()
    assert [c.id for c in reloaded.all()] == ["b"]


class Probe:
    def __init__(self, result):
        self.result = result
        self.urls = []

    def __call__(self, url, timeout_s=8.0):
        self.urls.append(url)
        return self.result


@pytest.fixture
def env(tmp_path):
    directory = FakeDirectory([AYAH, IBU, ADIK])
    probe = Probe(ProbeResult(ok=True, codec="h264", width=1920, height=1080, fps=15))
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, probe=probe,
                     firebase=FirebaseServices(FakeVerifier(TOKENS), directory, FakeAccounts()))
    with TestClient(app) as c:
        yield c, directory, probe, tmp_path


def test_access_rules(env):
    c, *_ = env
    assert c.get("/api/admin/cameras").status_code == 401
    assert c.get("/api/admin/cameras", headers={"Authorization": "Bearer t-ayah"}).status_code == 403


def test_list_masked(env):
    c, *_ = env
    r = c.get("/api/admin/cameras", headers=ADMIN)
    assert r.status_code == 200 and "SECRETPW" not in r.text
    cam = r.json()[0]
    assert cam["mainUrl"] == "rtsp://u:***@h/1" and cam["subUrl"] is None
    assert set(cam) == {"id", "name", "mainUrl", "subUrl", "isPublic", "lockedPrivate", "transcodeSub", "lat", "lng", "online", "telegramTopic"}


def test_create_camera_private_and_masked(env):
    c, *_ = env
    r = c.post("/api/admin/cameras", headers=ADMIN, json={"name": "Teras Belakang", "mainUrl": URL, "transcodeSub": True})
    assert r.status_code == 201 and "SECRETPW" not in r.text
    cam = r.json()
    assert cam["id"] == "teras-belakang" and cam["isPublic"] is False and cam["lockedPrivate"] is False
    assert cam["transcodeSub"] is True
    assert c.app.state.store.get("teras-belakang").main_url == URL
    r = c.post("/api/admin/cameras", headers=ADMIN, json={"name": "Teras Belakang", "mainUrl": URL})
    assert r.json()["id"] == "teras-belakang-2"


@pytest.mark.parametrize("body", [
    {"name": "", "mainUrl": URL},
    {"name": "A", "mainUrl": "http://h/1"},
    {"name": "A"},
    {"name": "A", "mainUrl": URL, "subUrl": "ftp://x"},
])
def test_create_rejects_bad_input(env, body):
    c, *_ = env
    r = c.post("/api/admin/cameras", headers=ADMIN, json=body)
    assert r.status_code == 422 and "SECRETPW" not in r.text


def test_patch_empty_url_unchanged_and_null_clears_sub(env):
    c, *_ = env
    store = c.app.state.store
    c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"subUrl": "rtsp://u:SECRETPW@h/1s"})
    assert store.get("musholla-depan").sub_url == "rtsp://u:SECRETPW@h/1s"
    r = c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"name": "Musholla", "mainUrl": "", "subUrl": ""})
    assert r.status_code == 200 and r.json()["name"] == "Musholla"
    assert store.get("musholla-depan").main_url == "rtsp://u:SECRETPW@h/1"
    assert store.get("musholla-depan").sub_url == "rtsp://u:SECRETPW@h/1s"
    c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"subUrl": None})
    assert store.get("musholla-depan").sub_url is None
    assert c.patch("/api/admin/cameras/tidak-ada", headers=ADMIN, json={"name": "x"}).status_code == 404


def test_unlock_requires_confirm_409(env):
    c, *_ = env
    r = c.patch("/api/admin/cameras/rumah-depan", headers=ADMIN, json={"lockedPrivate": False})
    assert r.status_code == 409 and r.json()["detail"] == "Konfirmasi dulu untuk melepas kunci privat"
    r = c.patch("/api/admin/cameras/rumah-depan", headers=ADMIN, json={"lockedPrivate": False, "confirmUnlock": True})
    assert r.status_code == 200 and r.json()["lockedPrivate"] is False
    # mengunci tidak perlu konfirmasi, dan kamera publik yang dikunci jadi privat
    r = c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"lockedPrivate": True})
    assert r.status_code == 200 and r.json()["lockedPrivate"] is True and r.json()["isPublic"] is False


def test_public_while_locked_409(env):
    c, *_ = env
    r = c.patch("/api/admin/cameras/rumah-depan", headers=ADMIN, json={"isPublic": True})
    assert r.status_code == 409 and r.json()["detail"] == "Lepas kunci privat dulu"


def test_delete_removes_from_users_and_snapshot(env):
    c, directory, _, tmp_path = env
    (tmp_path / "snapshots").mkdir(exist_ok=True)
    (tmp_path / "snapshots" / "rumah-depan.jpg").write_bytes(b"x")
    assert c.delete("/api/admin/cameras/rumah-depan", headers=ADMIN).status_code == 204
    assert c.app.state.store.get("rumah-depan") is None
    assert not (tmp_path / "snapshots" / "rumah-depan.jpg").exists()
    assert directory.get("u-ayah").allowed_camera_ids == ()
    assert c.get("/api/cameras", headers={"Authorization": "Bearer t-ayah"}).status_code == 200
    assert c.delete("/api/admin/cameras/rumah-depan", headers=ADMIN).status_code == 404


def test_test_connection_reports_codec(env):
    c, _, probe, _ = env
    r = c.post("/api/admin/cameras/test", headers=ADMIN, json={"mainUrl": URL})
    assert r.json() == {"reachable": True, "codec": "h264", "width": 1920, "height": 1080, "playable": True, "message": "Bisa diputar browser"}
    assert probe.urls == [URL]
    probe.result = ProbeResult(ok=True, codec="hevc", width=2560, height=1440)
    r = c.post("/api/admin/cameras/test", headers=ADMIN, json={"id": "rumah-depan"})
    assert r.json()["playable"] is False
    assert r.json()["message"] == "Codec ini tidak bisa diputar browser, pakai H.264 di pengaturan kamera"
    assert probe.urls[-1] == "rtsp://u:SECRETPW@h/2"
    probe.result = ProbeResult(ok=False, error="ConnectionRefused: rtsp://admin:***@192.168.1.9:554/h264")
    r = c.post("/api/admin/cameras/test", headers=ADMIN, json={"mainUrl": URL})
    assert r.json()["reachable"] is False and "SECRETPW" not in r.text
    assert r.json()["message"] == "Kamera menolak sambungan. Cek nomor port, biasanya 554."
    assert c.post("/api/admin/cameras/test", headers=ADMIN, json={}).status_code == 422


def test_changes_wake_sync(env):
    c, *_ = env
    wake: asyncio.Event = c.app.state.sync_wake
    for call in (
        lambda: c.post("/api/admin/cameras", headers=ADMIN, json={"name": "Baru", "mainUrl": URL}),
        lambda: c.patch("/api/admin/cameras/baru", headers=ADMIN, json={"name": "Baru 2"}),
        lambda: c.delete("/api/admin/cameras/baru", headers=ADMIN),
    ):
        wake.clear()
        assert call().status_code < 300
        assert wake.is_set()


@pytest.mark.parametrize(
    "error, expected",
    [
        (
            "ContainerTimeoutError: [Errno 1414092869] Operation timed out: 'rtsp://u:***@192.0.2.1:554/x'",
            "Kamera tidak menjawab. Cek alamat IP dan pastikan kamera menyala.",
        ),
        ("tidak ada jawaban dalam 10 detik", "Kamera tidak menjawab. Cek alamat IP dan pastikan kamera menyala."),
        (
            "ConnectionRefusedError: [Errno 111] Connection refused",
            "Kamera menolak sambungan. Cek nomor port, biasanya 554.",
        ),
        (
            "InvalidDataError: Server returned 401 Unauthorized (authorization failed)",
            "Username atau password kamera salah.",
        ),
        ("HTTPError: Server returned 404 Not Found", "Alamat stream tidak ditemukan. Cek bagian setelah nomor port."),
        ("tidak ada stream video", "Kamera tersambung tapi tidak mengirim video."),
        ("OSError: something odd", "Kamera tidak terjangkau. Cek alamat dan pastikan kamera menyala."),
    ],
)
def test_test_connection_explains_failure_in_plain_words(env, error, expected):
    c, _, probe, _ = env
    probe.result = ProbeResult(ok=False, error=error)
    r = c.post("/api/admin/cameras/test", headers=ADMIN, json={"mainUrl": URL})
    assert r.json()["reachable"] is False
    assert r.json()["message"] == expected


@pytest.fixture
def revoking(tmp_path):
    from tests.fakes import FakeRevoker

    revoker = FakeRevoker()
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, revoker=revoker,
                     probe=Probe(ProbeResult(ok=True, codec="h264")),
                     firebase=FirebaseServices(FakeVerifier(TOKENS), FakeDirectory([AYAH, IBU, ADIK]), FakeAccounts()))
    with TestClient(app) as c:
        yield c, revoker


def test_making_camera_private_cuts_running_streams(revoking):
    c, revoker = revoking
    assert c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"isPublic": False}).status_code == 200
    assert revoker.revoked == [{"musholla-depan"}]


def test_locking_public_camera_cuts_running_streams(revoking):
    c, revoker = revoking
    assert c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"lockedPrivate": True}).status_code == 200
    assert revoker.revoked == [{"musholla-depan"}]


def test_renaming_camera_cuts_nothing(revoking):
    c, revoker = revoking
    assert c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"name": "Musholla"}).status_code == 200
    assert revoker.revoked == []


def test_set_and_clear_telegram_topic(env):
    c, *_ = env
    r = c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"telegramTopic": 4})
    assert r.status_code == 200 and r.json()["telegramTopic"] == 4
    assert c.app.state.store.get("musholla-depan").telegram_topic == 4
    r = c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"telegramTopic": None})
    assert r.json()["telegramTopic"] is None


def test_telegram_topic_unique(env):
    c, *_ = env
    c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"telegramTopic": 4})
    r = c.patch("/api/admin/cameras/rumah-depan", headers=ADMIN, json={"telegramTopic": 4})
    assert r.status_code == 409 and r.json()["detail"] == "Topik ini sudah dipakai kamera Musholla depan"
    r = c.post("/api/admin/cameras", headers=ADMIN, json={"name": "Baru", "mainUrl": URL, "telegramTopic": 4})
    assert r.status_code == 409
    # kamera yang sama boleh menyimpan ulang topiknya sendiri
    assert c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"telegramTopic": 4}).status_code == 200


@pytest.mark.parametrize("value", [True, "4", 0, -2, 1.5])
def test_telegram_topic_rejects_bool_and_text(env, value):
    c, *_ = env
    r = c.patch("/api/admin/cameras/musholla-depan", headers=ADMIN, json={"telegramTopic": value})
    assert r.status_code == 422 and r.json()["detail"] == "Topik Telegram tidak valid"


def test_create_with_telegram_topic(env):
    c, *_ = env
    r = c.post("/api/admin/cameras", headers=ADMIN, json={"name": "Baru", "mainUrl": URL, "telegramTopic": 7})
    assert r.status_code == 201 and r.json()["telegramTopic"] == 7
