import pytest
from fastapi.testclient import TestClient

from pantau.main import Settings, create_app

ENV = {
    "CAM1_ID": "musholla-depan", "CAM1_NAME": "Musholla depan", "CAM1_MAIN": "rtsp://u:SECRETPW@h/1", "CAM1_PUBLIC": "true",
    "CAM2_ID": "rumah-depan", "CAM2_NAME": "Rumah depan", "CAM2_MAIN": "rtsp://u:SECRETPW@h/2", "CAM2_LOCKED": "true",
}


@pytest.fixture
def client(tmp_path):
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False)
    with TestClient(app) as c:
        yield c


def test_health(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_cameras_lists_only_public_without_urls(client):
    r = client.get("/api/cameras")
    assert r.status_code == 200
    data = r.json()
    assert [c["id"] for c in data] == ["musholla-depan"]
    cam = data[0]
    assert cam["hls"] == "/stream/musholla-depan/sub/index.m3u8"
    assert cam["whep"] == "/webrtc/musholla-depan/sub/whep"
    assert cam["online"] is None and cam["snapshotAt"] is None
    assert set(cam) == {"id", "name", "lat", "lng", "heading", "online", "snapshotAt", "snapshot", "hls", "whep", "hlsMain", "whepMain"}
    assert cam["snapshot"] == "/api/cameras/musholla-depan/snapshot.jpg"
    assert cam["hlsMain"] is None and cam["whepMain"] is None
    assert "SECRETPW" not in r.text and "rtsp" not in r.text


def test_camera_stats_counts_every_camera_without_names(client):
    status = client.app.state.status
    assert client.get("/api/cameras/stats").json() == {"total": 2, "public": 1, "online": 0, "offline": 0, "unknown": 2}
    status.get("musholla-depan")  # belum dicek tidak membuat entri
    status._status["musholla-depan"] = type(status.get("x"))(online=True)
    status._status["rumah-depan"] = type(status.get("x"))(online=False)
    r = client.get("/api/cameras/stats")
    assert r.json() == {"total": 2, "public": 1, "online": 1, "offline": 1, "unknown": 0}
    assert "rumah" not in r.text.lower() and "musholla" not in r.text.lower()


def test_auth_hook(client):
    ok = client.post("/api/mediamtx/auth", json={
        "action": "read", "path": "musholla-depan/sub", "protocol": "hls", "ip": "1.2.3.4", "user": "", "password": "",
    })
    assert ok.status_code == 200
    for path in ["musholla-depan/main", "rumah-depan/sub"]:
        assert client.post("/api/mediamtx/auth", json={"action": "read", "path": path}).status_code == 401
    assert client.post("/api/mediamtx/auth", json={"action": "publish", "path": "musholla-depan/sub"}).status_code == 401


def test_auth_hook_rejects_garbage(client):
    assert client.post("/api/mediamtx/auth", content=b"not json", headers={"content-type": "application/json"}).status_code in (401, 422)
    assert client.post("/api/mediamtx/auth", json={"path": "musholla-depan/sub"}).status_code in (401, 422)


def test_snapshot_private_is_404(client):
    assert client.get("/api/cameras/rumah-depan/snapshot.jpg").status_code == 404
    assert client.get("/api/cameras/musholla-depan/snapshot.jpg").status_code == 404


def test_snapshot_served_for_public(tmp_path):
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False)
    with TestClient(app) as c:
        (tmp_path / "snapshots").mkdir(exist_ok=True)
        (tmp_path / "snapshots" / "musholla-depan.jpg").write_bytes(b"\xff\xd8jpg")
        (tmp_path / "snapshots" / "rumah-depan.jpg").write_bytes(b"\xff\xd8jpg")
        r = c.get("/api/cameras/musholla-depan/snapshot.jpg")
        assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
        assert r.headers["cache-control"] == "no-cache"
        assert c.get("/api/cameras/rumah-depan/snapshot.jpg").status_code == 404
        assert c.get("/api/cameras/..%2Fcameras/snapshot.jpg").status_code == 404


def test_startup_fails_on_corrupt_store(tmp_path):
    (tmp_path / "cameras.json").write_text("{rusak")
    with pytest.raises(Exception):
        with TestClient(create_app(Settings(data_dir=tmp_path), env={}, start_background=False)):
            pass


def test_settings_from_env():
    s = Settings.from_env({"PANTAU_DATA_DIR": "/x", "PANTAU_MEDIAMTX_API": "http://m:1"})
    assert str(s.data_dir).replace("\\", "/") == "/x" and s.mediamtx_api_url == "http://m:1"


def test_auth_hook_internal_account(tmp_path):
    env = {**ENV, "CAM1_TRANSCODE": "true"}
    app = create_app(Settings(data_dir=tmp_path, internal_secret="int-key"), env=env, start_background=False)
    with TestClient(app) as c:
        ok = {"action": "publish", "path": "musholla-depan/sub", "user": "pantau-internal", "password": "int-key", "ip": "::1"}
        assert c.post("/api/mediamtx/auth", json=ok).status_code == 200
        # sandi benar tapi dari luar container MediaMTX: ditolak
        assert c.post("/api/mediamtx/auth", json={**ok, "action": "read", "path": "rumah-depan/main", "ip": "172.19.0.4"}).status_code == 401
        assert c.post("/api/mediamtx/auth", json={**ok, "action": "read", "path": "rumah-depan/main"}).status_code == 200
        assert c.post("/api/mediamtx/auth", json={**ok, "password": "salah"}).status_code == 401
        assert c.post("/api/mediamtx/auth", json={**ok, "user": "", "password": ""}).status_code == 401


def test_settings_reads_internal_secret():
    assert Settings.from_env({"PANTAU_INTERNAL_SECRET": "k"}).internal_secret == "k"
    assert Settings.from_env({}).internal_secret is None


def test_config_entry_from_header(client):
    assert client.get("/api/config").json()["entry"] == "public"
    assert client.get("/api/config", headers={"X-Pantau-Entry": "local"}).json()["entry"] == "local"
    assert client.get("/api/config", headers={"X-Pantau-Entry": "admin"}).json()["entry"] == "public"
    assert client.get("/api/config").json()["map"] == {"lat": -2.5, "lng": 118.0, "zoom": 5}


def test_map_center_from_env():
    assert Settings.from_env({"PANTAU_MAP_CENTER": "-6.2,106.8,17"}).map_center == (-6.2, 106.8, 17)
    assert Settings.from_env({"PANTAU_MAP_CENTER": "ngawur"}).map_center == (-2.5, 118.0, 5)
    assert Settings.from_env({"PANTAU_MAP_CENTER": "99,0,5"}).map_center == (-2.5, 118.0, 5)


def test_map_center_zoom_optional_like_google_maps_copy():
    s = Settings.from_env({"PANTAU_MAP_CENTER": "-6.447343684300967, 106.72240683672223"})
    assert s.map_center == (-6.447343684300967, 106.72240683672223, 17)


def _fb(directory=None):
    from pantau.firebase import FirebaseServices
    from tests.fakes import ADIK, AYAH, IBU, TOKENS, FakeAccounts, FakeDirectory, FakeVerifier
    return FirebaseServices(
        verifier=FakeVerifier(TOKENS),
        directory=directory or FakeDirectory([AYAH, IBU, ADIK]),
        accounts=FakeAccounts(),
    )


def test_hook_with_token(tmp_path):
    from dataclasses import replace
    from tests.fakes import ADIK, AYAH, IBU, FakeDirectory
    directory = FakeDirectory([AYAH, IBU, ADIK])
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, firebase=_fb(directory))
    with TestClient(app) as c:
        def hook(**kw):
            return c.post("/api/mediamtx/auth", json={"action": "read", "path": "rumah-depan/sub", "ip": "1.2.3.4", **kw}).status_code
        assert hook(token="t-ayah") == 200
        assert hook(query="token=t-ayah") == 200
        assert hook(token="t-adik") == 401
        assert hook() == 401
        directory.put(replace(AYAH, disabled=True))
        c.app.state.identity.invalidate("u-ayah")
        assert hook(token="t-ayah") == 401


SECRET = "rahasia-internal"


@pytest.fixture
def fb(tmp_path):
    app = create_app(Settings(data_dir=tmp_path, internal_secret=SECRET), env=ENV, start_background=False, firebase=_fb())
    with TestClient(app) as c:
        yield c


def bearer(t):
    return {"Authorization": f"Bearer {t}"}


LOCAL = {"X-Pantau-Entry": "local"}


def test_cameras_user_sees_allowed_private(fb):
    r = fb.get("/api/cameras", headers=bearer("t-ayah"))
    assert [c["id"] for c in r.json()] == ["musholla-depan", "rumah-depan"]
    home = r.json()[1]
    assert home["snapshot"].startswith("/api/cameras/rumah-depan/snapshot.jpg?exp=") and "sig=" in home["snapshot"]
    assert [c["id"] for c in fb.get("/api/cameras").json()] == ["musholla-depan"]
    assert [c["id"] for c in fb.get("/api/cameras", headers=bearer("t-adik")).json()] == ["musholla-depan"]
    for t in (None, "t-ayah", "t-ibu"):
        text = fb.get("/api/cameras", headers=bearer(t) if t else {}).text
        assert "SECRETPW" not in text and "rtsp" not in text and "mainUrl" not in text


def test_main_urls_only_local_and_logged_in(fb):
    home = fb.get("/api/cameras", headers={**bearer("t-ayah"), **LOCAL}).json()[1]
    assert home["hlsMain"] == "/stream/rumah-depan/main/index.m3u8"
    assert home["whepMain"] == "/webrtc/rumah-depan/main/whep"
    assert fb.get("/api/cameras", headers=bearer("t-ayah")).json()[1]["hlsMain"] is None
    assert fb.get("/api/cameras", headers=LOCAL).json()[0]["hlsMain"] is None


def test_admin_sees_flags(fb):
    cams = fb.get("/api/cameras", headers=bearer("t-ibu")).json()
    assert [c["id"] for c in cams] == ["musholla-depan", "rumah-depan"]
    assert cams[1]["isPublic"] is False and cams[1]["lockedPrivate"] is True
    assert "isPublic" not in fb.get("/api/cameras", headers=bearer("t-ayah")).json()[0]


def test_bad_or_disabled_token_on_cameras(fb):
    r = fb.get("/api/cameras", headers=bearer("palsu"))
    assert r.status_code == 401
    fb.app.state.identity._directory.delete("u-adik")
    r = fb.get("/api/cameras", headers=bearer("t-adik"))
    assert r.status_code == 403 and r.json()["detail"] == "Akun ini dinonaktifkan"


def test_snapshot_private_needs_signature(fb, tmp_path):
    (tmp_path / "snapshots").mkdir(exist_ok=True)
    (tmp_path / "snapshots" / "rumah-depan.jpg").write_bytes(b"\xff\xd8jpg")
    url = fb.get("/api/cameras", headers=bearer("t-ayah")).json()[1]["snapshot"]
    assert fb.get(url).status_code == 200
    assert fb.get("/api/cameras/rumah-depan/snapshot.jpg").status_code == 404
    assert fb.get(url.replace("rumah-depan", "musholla-depan")).status_code in (200, 404)
    assert fb.get(url + "0").status_code == 404
    from pantau.signing import sign_snapshot
    old = sign_snapshot("rumah-depan", SECRET, now=1000.0)
    assert fb.get(f"/api/cameras/rumah-depan/snapshot.jpg?{old}").status_code == 404


def test_location_admin_only(fb):
    body = {"lat": -6.2, "lng": 106.8}
    r = fb.patch("/api/cameras/musholla-depan/location", json=body, headers=LOCAL)
    assert r.status_code == 403 and r.json()["detail"] == "Atur titik khusus admin"
    assert fb.patch("/api/cameras/musholla-depan/location", json=body, headers=bearer("t-ayah")).status_code == 403
    r = fb.patch("/api/cameras/rumah-depan/location", json=body, headers=bearer("t-ibu"))
    assert r.status_code == 200 and (r.json()["lat"], r.json()["lng"]) == (-6.2, 106.8)
    r = fb.patch("/api/cameras/rumah-depan/location", json={"lat": None, "lng": None}, headers=bearer("t-ibu"))
    assert r.json()["lat"] is None


def test_location_bad_input(fb):
    h = bearer("t-ibu")
    assert fb.patch("/api/cameras/tidak-ada/location", json={"lat": 1, "lng": 1}, headers=h).status_code == 404
    assert fb.patch("/api/cameras/musholla-depan/location", json={"lat": 1, "lng": None}, headers=h).status_code == 422
    assert fb.patch("/api/cameras/musholla-depan/location", json={"lat": 91, "lng": 1}, headers=h).status_code == 422
    assert fb.patch("/api/cameras/musholla-depan/location", content=b"x", headers=h).status_code == 422
    bad = {"lat": 1, "lng": 1, "heading": 360}
    assert fb.patch("/api/cameras/musholla-depan/location", json=bad, headers=h).status_code == 422


def test_location_heading_kept_unless_sent_and_cleared_with_point(fb):
    h = bearer("t-ibu")
    url = "/api/cameras/rumah-depan/location"
    assert all(c.get("heading", "ada") is None for c in fb.get("/api/cameras", headers=h).json())
    r = fb.patch(url, json={"lat": -6.2, "lng": 106.8, "heading": 135}, headers=h)
    assert r.status_code == 200 and r.json()["heading"] == 135
    # Menyeret titik tidak mengirim heading: arah tetap.
    assert fb.patch(url, json={"lat": -6.3, "lng": 106.8}, headers=h).json()["heading"] == 135
    assert fb.patch(url, json={"lat": -6.3, "lng": 106.8, "heading": None}, headers=h).json()["heading"] is None
    fb.patch(url, json={"lat": -6.3, "lng": 106.8, "heading": 90}, headers=h)
    # Menghapus titik ikut menghapus arah.
    assert fb.patch(url, json={"lat": None, "lng": None}, headers=h).json()["heading"] is None


WEB_ENV = {"FIREBASE_WEB_API_KEY": "k", "FIREBASE_WEB_AUTH_DOMAIN": "p.firebaseapp.com", "FIREBASE_WEB_PROJECT_ID": "p", "FIREBASE_WEB_APP_ID": "1:2:web:3"}


def test_config_firebase_and_viewer(tmp_path):
    s = Settings.from_env(WEB_ENV)
    s.data_dir = tmp_path
    with TestClient(create_app(s, env=ENV, start_background=False, firebase=_fb())) as c:
        cfg = c.get("/api/config", headers=bearer("t-ayah")).json()
        assert cfg["firebase"] == {"apiKey": "k", "authDomain": "p.firebaseapp.com", "projectId": "p", "appId": "1:2:web:3"}
        assert cfg["viewer"] == {"username": "ayah", "role": "user"}
        assert c.get("/api/config").json()["viewer"] is None
        assert c.get("/api/config", headers=bearer("palsu")).status_code == 401
    with TestClient(create_app(s, env=ENV, start_background=False)) as c:
        assert c.get("/api/config").json()["firebase"] is None
    assert Settings.from_env({**WEB_ENV, "FIREBASE_WEB_APP_ID": ""}).firebase_web is None


def test_public_cameras_hide_topic(tmp_path):
    from pantau.cameras import CameraPatch
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False)
    with TestClient(app) as c:
        c.app.state.store.update("musholla-depan", CameraPatch(telegram_topic=2))
        r = c.get("/api/cameras")
        assert "telegram" not in r.text.lower() and "topic" not in r.text.lower()


def test_settings_telegram_and_timezone():
    s = Settings.from_env({"TELEGRAM_API_ID": "12", "TELEGRAM_API_HASH": "rahasia", "PANTAU_RECORDING_CACHE_MB": "512"})
    assert (s.telegram_api_id, s.telegram_api_hash, s.recording_cache_mb, s.timezone) == (12, "rahasia", 512, "Asia/Jakarta")
    assert Settings.from_env({"TELEGRAM_API_ID": "abc"}).telegram_api_id is None
    assert Settings.from_env({"PANTAU_TIMEZONE": "Mars/Base"}).timezone == "Asia/Jakarta"
    assert Settings.from_env({"PANTAU_TIMEZONE": "Asia/Makassar"}).timezone == "Asia/Makassar"
    assert Settings.from_env({"PANTAU_RECORDING_CACHE_MB": "nol"}).recording_cache_mb == 2048


def test_settings_repr_hides_hash():
    assert "rahasia" not in repr(Settings.from_env({"TELEGRAM_API_HASH": "rahasia"}))


def test_config_includes_timezone(client):
    assert client.get("/api/config").json()["timezone"] == "Asia/Jakarta"


def test_app_has_recordings_state(client):
    assert client.app.state.catalog.count() == 0
    assert client.app.state.scanner.status.state == "disconnected"


def test_config_turnstile_site_key_only_when_login_enabled(tmp_path):
    s = Settings.from_env({**WEB_ENV, "TURNSTILE_SITE_KEY": " 0x4AAAAkunci "})
    s.data_dir = tmp_path
    with TestClient(create_app(s, env=ENV, start_background=False, firebase=_fb())) as c:
        assert c.get("/api/config").json()["turnstileSiteKey"] == "0x4AAAAkunci"
    with TestClient(create_app(s, env=ENV, start_background=False)) as c:
        assert c.get("/api/config").json()["turnstileSiteKey"] is None
    assert Settings.from_env({"TURNSTILE_SITE_KEY": "  "}).turnstile_site_key is None
