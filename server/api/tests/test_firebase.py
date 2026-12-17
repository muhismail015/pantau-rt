import pytest
from firebase_admin import auth

from pantau.firebase import FirebaseVerifier
from pantau.identity import InvalidToken


def test_verifier_tolerates_small_clock_skew(monkeypatch):
    seen = {}

    def fake_verify(token, app=None, check_revoked=False, clock_skew_seconds=0):
        seen.update(app=app, check_revoked=check_revoked, skew=clock_skew_seconds)
        return {"uid": "u-1"}

    monkeypatch.setattr(auth, "verify_id_token", fake_verify)
    assert FirebaseVerifier("app").verify("t") == "u-1"
    assert seen == {"app": "app", "check_revoked": False, "skew": 10}


def test_verifier_wraps_errors_with_reason(monkeypatch):
    def boom(*_a, **_k):
        raise ValueError("Token used too early")

    monkeypatch.setattr(auth, "verify_id_token", boom)
    with pytest.raises(InvalidToken, match="ValueError: Token used too early"):
        FirebaseVerifier("app").verify("t")
