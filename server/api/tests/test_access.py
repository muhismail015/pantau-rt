import pytest

from pantau.access import AuthRequest, is_allowed, parse_path
from pantau.cameras import Camera, CameraPatch, CameraStore


@pytest.fixture
def store(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([
        Camera(id="musholla-depan", name="M", main_url="rtsp://h/1", is_public=True),
        Camera(id="musholla-dalam", name="D", main_url="rtsp://h/2", is_public=False),
        Camera(id="rumah-depan", name="R", main_url="rtsp://h/3", locked_private=True),
        Camera(id="musholla-kecil", name="K", main_url="rtsp://h/4", is_public=True, transcode_sub=True),
    ])
    return s


def test_parse_path():
    assert parse_path("musholla-depan/sub") == ("musholla-depan", "sub")
    assert parse_path("musholla-depan/main") == ("musholla-depan", "main")
    assert parse_path("musholla-depan/hd") is None


def test_public_sub_allowed(store):
    assert is_allowed(AuthRequest("read", "musholla-depan/sub"), store)


@pytest.mark.parametrize("action,path", [
    ("read", "musholla-depan/main"),
    ("read", "musholla-dalam/sub"),
    ("read", "rumah-depan/sub"),
    ("read", "tidak-ada/sub"),
    ("publish", "musholla-depan/sub"),
    ("playback", "musholla-depan/sub"),
    ("api", ""),
    ("read", ""),
    ("read", "musholla-depan"),
    ("read", "musholla-depan/sub/extra"),
    ("read", "musholla-depan/sub/../main"),
    ("read", "/musholla-depan/sub"),
    ("read", "musholla-depan/sub/"),
    ("read", "%2e%2e/sub"),
    ("read", "MUSHOLLA-DEPAN/sub"),
    ("read", "musholla-depan/SUB"),
])
def test_denied(store, action, path):
    assert not is_allowed(AuthRequest(action, path), store)


def test_follows_store_changes(store):
    store.update("musholla-depan", CameraPatch(is_public=False))
    assert not is_allowed(AuthRequest("read", "musholla-depan/sub"), store)


SECRET = "s3cret-internal"


def internal(action, path, password=SECRET, user="pantau-internal", ip="::1"):
    return AuthRequest(action, path, user=user, password=password, ip=ip)


@pytest.mark.parametrize("ip", ["172.19.0.4", "1.2.3.4", "", "::ffff:172.19.0.4"])
def test_internal_account_only_from_loopback(store, ip):
    # ffmpeg berjalan di dalam container MediaMTX dan tersambung lewat localhost.
    # Dari alamat lain (nginx, internet), sandi internal yang bocor tidak membuka kamera privat.
    assert not is_allowed(internal("read", "rumah-depan/main", ip=ip), store, internal_secret=SECRET)


@pytest.mark.parametrize("ip", ["::1", "127.0.0.1", "::ffff:127.0.0.1"])
def test_internal_account_from_loopback(store, ip):
    assert is_allowed(internal("read", "rumah-depan/main", ip=ip), store, internal_secret=SECRET)


def test_internal_can_read_main_of_any_camera(store):
    assert is_allowed(internal("read", "rumah-depan/main"), store, internal_secret=SECRET)
    assert is_allowed(internal("read", "musholla-kecil/main"), store, internal_secret=SECRET)


def test_internal_can_publish_only_transcoded_sub(store):
    assert is_allowed(internal("publish", "musholla-kecil/sub"), store, internal_secret=SECRET)
    assert not is_allowed(internal("publish", "musholla-depan/sub"), store, internal_secret=SECRET)
    assert not is_allowed(internal("publish", "musholla-kecil/main"), store, internal_secret=SECRET)


@pytest.mark.parametrize("req,secret", [
    (internal("read", "rumah-depan/main", password="salah"), SECRET),
    (internal("read", "rumah-depan/main", user="admin"), SECRET),
    (internal("read", "rumah-depan/main", password=""), ""),      # secret kosong = akun internal mati
    (internal("read", "rumah-depan/main", password=""), None),
    (internal("read", "../main"), SECRET),
    (internal("api", ""), SECRET),
])
def test_internal_denied(store, req, secret):
    assert not is_allowed(req, store, internal_secret=secret)


def test_public_rules_unchanged_with_secret(store):
    assert is_allowed(AuthRequest("read", "musholla-kecil/sub"), store, internal_secret=SECRET)
    assert not is_allowed(AuthRequest("read", "musholla-kecil/main"), store, internal_secret=SECRET)


def _identity():
    from pantau.identity import Identity
    from tests.fakes import ADIK, AYAH, IBU, TOKENS, FakeDirectory, FakeVerifier
    return Identity(FakeVerifier(TOKENS), FakeDirectory([AYAH, IBU, ADIK]))


def test_hook_token_from_field_and_query(store):
    ident = _identity()
    assert is_allowed(AuthRequest("read", "rumah-depan/sub", token="t-ayah"), store, identity=ident)
    assert is_allowed(AuthRequest("read", "rumah-depan/main", token="t-ayah"), store, identity=ident)
    assert is_allowed(AuthRequest("read", "rumah-depan/sub", query="token=t-ayah"), store, identity=ident)
    assert is_allowed(AuthRequest("read", "rumah-depan/sub", query="a=1&token=t-ayah"), store, identity=ident)
    # user tanpa izin rumah-depan, token salah, dan publish tetap ditolak
    assert not is_allowed(AuthRequest("read", "rumah-depan/sub", token="t-adik"), store, identity=ident)
    assert not is_allowed(AuthRequest("read", "rumah-depan/sub", token="palsu"), store, identity=ident)
    assert not is_allowed(AuthRequest("publish", "rumah-depan/sub", token="t-ayah"), store, identity=ident)
    assert not is_allowed(AuthRequest("read", "rumah-depan/sub", token="t-ayah"), store)
    # admin melihat kamera privat apa pun, token tidak valid tetap dapat kamera publik
    assert is_allowed(AuthRequest("read", "musholla-dalam/main", token="t-ibu"), store, identity=ident)
    assert is_allowed(AuthRequest("read", "musholla-depan/sub", token="palsu"), store, identity=ident)
