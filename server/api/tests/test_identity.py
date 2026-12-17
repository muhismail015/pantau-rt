from dataclasses import replace

import pytest

from pantau.access import can_view
from pantau.cameras import Camera
from pantau.identity import AuthFailure, Identity, Viewer
from tests.fakes import ADIK, AYAH, IBU, TOKENS, FakeDirectory, FakeVerifier


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def directory():
    return FakeDirectory([AYAH, IBU, ADIK])


@pytest.fixture
def identity(directory, clock):
    return Identity(FakeVerifier(TOKENS), directory, clock=clock)


def test_no_header_is_public(identity):
    assert identity.viewer_from_header(None) is None
    assert identity.viewer_from_header("") is None


def test_valid_token_gives_viewer(identity):
    v = identity.viewer_from_header("Bearer t-ayah")
    assert v == Viewer(uid="u-ayah", username="ayah", role="user", allowed_camera_ids=frozenset({"rumah-depan"}))
    assert not v.is_admin
    assert identity.viewer_from_header("Bearer t-ibu").is_admin


@pytest.mark.parametrize("header", ["Bearer nope", "Bearer ", "Basic dXNlcg==", "t-ayah"])
def test_bad_token_401(identity, header):
    with pytest.raises(AuthFailure) as e:
        identity.viewer_from_header(header)
    assert e.value.status == 401


def test_missing_profile_403(directory, identity):
    directory.delete("u-adik")
    with pytest.raises(AuthFailure) as e:
        identity.viewer_from_header("Bearer t-adik")
    assert e.value.status == 403


def test_disabled_profile_403_within_ttl(directory, identity, clock):
    assert identity.viewer_from_header("Bearer t-ayah") is not None
    directory.put(replace(AYAH, disabled=True))
    clock.t += 31
    with pytest.raises(AuthFailure) as e:
        identity.viewer_from_header("Bearer t-ayah")
    assert e.value.status == 403
    assert e.value.message == "Akun ini dinonaktifkan"
    assert identity.viewer_from_token("t-ayah") is None


def test_invalidate_drops_cache(directory, identity):
    identity.viewer_from_header("Bearer t-ayah")
    directory.put(replace(AYAH, disabled=True))
    identity.invalidate("u-ayah")
    with pytest.raises(AuthFailure):
        identity.viewer_from_header("Bearer t-ayah")


def test_token_verification_cached(clock, directory):
    verifier = FakeVerifier(TOKENS)
    ident = Identity(verifier, directory, clock=clock)
    for _ in range(3):
        ident.viewer_from_token("t-ayah")
    assert verifier.calls == 1
    clock.t += 61
    ident.viewer_from_token("t-ayah")
    assert verifier.calls == 2


def test_identity_disabled_rejects_any_token():
    ident = Identity(None, None)
    assert not ident.enabled
    assert ident.viewer_from_header(None) is None
    with pytest.raises(AuthFailure) as e:
        ident.viewer_from_header("Bearer t-ayah")
    assert e.value.status == 401
    assert ident.viewer_from_token("t-ayah") is None


PUB = Camera(id="musholla-depan", name="M", main_url="rtsp://h/1", is_public=True)
PRIV = Camera(id="musholla-dalam", name="D", main_url="rtsp://h/2")
HOME = Camera(id="rumah-depan", name="R", main_url="rtsp://h/3", locked_private=True)
USER = Viewer(uid="u", username="ayah", role="user", allowed_camera_ids=frozenset({"rumah-depan", "sudah-dihapus"}))
ADMIN = Viewer(uid="a", username="ibu", role="admin", allowed_camera_ids=frozenset())


def test_can_view_matrix():
    assert can_view(None, PUB, "sub")
    assert not can_view(None, PUB, "main")
    assert not can_view(None, PRIV, "sub")
    assert not can_view(None, HOME, "sub")

    assert can_view(USER, PUB, "sub") and can_view(USER, PUB, "main")
    assert can_view(USER, HOME, "sub") and can_view(USER, HOME, "main")
    assert not can_view(USER, PRIV, "sub")

    for cam in (PUB, PRIV, HOME):
        assert can_view(ADMIN, cam, "sub") and can_view(ADMIN, cam, "main")


def test_rejected_token_logs_reason_without_token(identity, caplog):
    with caplog.at_level("WARNING", logger="pantau.identity"):
        with pytest.raises(AuthFailure):
            identity.viewer_from_header("Bearer rahasia-sekali")
    assert "token tidak dikenal" in caplog.text
    assert "rahasia-sekali" not in caplog.text


def test_rejected_token_is_cached_and_logged_once(directory, clock, caplog):
    # HLS meminta segmen tiap detik; token kedaluwarsa tidak boleh memeriksa ulang dan mencatat tiap kali.
    verifier = FakeVerifier(TOKENS)
    identity = Identity(verifier, directory, clock=clock)
    with caplog.at_level("WARNING", logger="pantau.identity"):
        for _ in range(5):
            with pytest.raises(AuthFailure):
                identity.viewer_from_header("Bearer basi")
    assert verifier.calls == 1
    assert caplog.text.count("Token ditolak") == 1


def test_rejected_token_rechecked_after_ttl(directory, clock):
    verifier = FakeVerifier(TOKENS)
    identity = Identity(verifier, directory, clock=clock)
    with pytest.raises(AuthFailure):
        identity.viewer_from_header("Bearer basi")
    clock.t += 61
    with pytest.raises(AuthFailure):
        identity.viewer_from_header("Bearer basi")
    assert verifier.calls == 2


def test_rejection_log_redacts_token_fragments(directory, clock, caplog):
    class LeakyVerifier:
        def verify(self, token):
            from pantau.identity import InvalidToken

            raise InvalidToken("InvalidIdTokenError: Wrong number of segments in token: b'eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMzQ1'")

    identity = Identity(LeakyVerifier(), directory, clock=clock)
    with caplog.at_level("WARNING", logger="pantau.identity"):
        with pytest.raises(AuthFailure):
            identity.viewer_from_header("Bearer x")
    assert "Wrong number of segments" in caplog.text
    assert "eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMzQ1" not in caplog.text


def test_rejection_log_keeps_error_names(directory, clock, caplog):
    class FetchFails:
        def verify(self, token):
            from pantau.identity import InvalidToken

            raise InvalidToken("CertificateFetchError: Could not fetch certificates")

    identity = Identity(FetchFails(), directory, clock=clock)
    with caplog.at_level("WARNING", logger="pantau.identity"):
        with pytest.raises(AuthFailure):
            identity.viewer_from_header("Bearer x")
    assert "CertificateFetchError" in caplog.text
