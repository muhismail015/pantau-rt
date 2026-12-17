from urllib.parse import parse_qs

from pantau.signing import sign_snapshot, verify_snapshot

S = "rahasia"


def _qs(q):
    d = parse_qs(q)
    return d["exp"][0], d["sig"][0]


def test_sign_roundtrip():
    exp, sig = _qs(sign_snapshot("rumah-depan", S, now=1000.0))
    assert int(exp) >= 1000 + 600
    assert verify_snapshot("rumah-depan", exp, sig, S, now=1500.0)


def test_sign_expired():
    exp, sig = _qs(sign_snapshot("rumah-depan", S, now=1000.0))
    assert not verify_snapshot("rumah-depan", exp, sig, S, now=int(exp) + 1)


def test_sign_wrong_camera_or_secret():
    exp, sig = _qs(sign_snapshot("rumah-depan", S, now=1000.0))
    assert not verify_snapshot("musholla-dalam", exp, sig, S, now=1000.0)
    assert not verify_snapshot("rumah-depan", exp, sig, "lain", now=1000.0)


def test_sign_tampered():
    exp, sig = _qs(sign_snapshot("rumah-depan", S, now=1000.0))
    assert not verify_snapshot("rumah-depan", str(int(exp) + 9999), sig, S, now=1000.0)
    assert not verify_snapshot("rumah-depan", exp, sig[:-1] + ("0" if sig[-1] != "0" else "1"), S, now=1000.0)
    assert not verify_snapshot("rumah-depan", "abc", sig, S, now=1000.0)
    assert not verify_snapshot("rumah-depan", exp, "", S, now=1000.0)


def test_sign_stable_within_window():
    assert sign_snapshot("x", S, now=1000.0) == sign_snapshot("x", S, now=1100.0)


def test_recording_signature_roundtrip():
    from pantau.signing import sign_recording, verify_recording
    exp, sig = _qs(sign_recording(1, "cam", 5, S, now=1000.0))
    assert verify_recording(1, "cam", 5, exp, sig, S, now=1500.0)


def test_recording_signature_bound_to_chat_and_message():
    from pantau.signing import sign_recording, verify_recording
    exp, sig = _qs(sign_recording(1, "cam", 5, S, now=1000.0))
    assert not verify_recording(2, "cam", 5, exp, sig, S, now=1000.0)
    assert not verify_recording(1, "cam", 6, exp, sig, S, now=1000.0)
    assert not verify_recording(1, "lain", 5, exp, sig, S, now=1000.0)
    assert not verify_snapshot("5", exp, sig, S, now=1000.0)


def test_recording_signature_expires():
    from pantau.signing import sign_recording, verify_recording
    exp, sig = _qs(sign_recording(1, "cam", 5, S, now=1000.0))
    assert not verify_recording(1, "cam", 5, exp, sig, S, now=int(exp) + 1)
    assert not verify_recording(1, "cam", 5, "", sig, S, now=1000.0)


def test_snapshot_signature_unchanged():
    import hashlib
    import hmac
    exp, sig = _qs(sign_snapshot("rumah-depan", S, now=1000.0))
    assert sig == hmac.new(S.encode(), f"rumah-depan:{exp}".encode(), hashlib.sha256).hexdigest()
