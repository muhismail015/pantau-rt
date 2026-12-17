"""URL bertanda tangan untuk gambar diam kamera privat dan media rekaman (berlaku sekitar 15 menit)."""

from __future__ import annotations

import hashlib
import hmac
from urllib.parse import urlencode

SNAPSHOT_TTL_S = 900
RECORDING_TTL_S = 900
# exp dibulatkan per 5 menit supaya URL-nya sama selama jendela itu dan gambar bisa di-cache browser.
_WINDOW_S = 300


def _hmac(message: str, secret: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def _exp(now: float, ttl_s: int) -> str:
    return str(int(now // _WINDOW_S) * _WINDOW_S + ttl_s)


def _verify(message: str, exp: str, sig: str, secret: str, now: float) -> bool:
    if not exp.isdigit() or not sig or int(exp) < now:
        return False
    return hmac.compare_digest(_hmac(message, secret), sig)


def sign_snapshot(camera_id: str, secret: str, now: float, ttl_s: int = SNAPSHOT_TTL_S) -> str:
    exp = _exp(now, ttl_s)
    return urlencode({"exp": exp, "sig": _hmac(f"{camera_id}:{exp}", secret)})


def verify_snapshot(camera_id: str, exp: str, sig: str, secret: str, now: float) -> bool:
    return _verify(f"{camera_id}:{exp}", exp, sig, secret, now)


# chat_id ikut ditandatangani karena ID pesan hanya unik dalam satu grup; camera_id karena topik bisa
# dipindah ke kamera lain (mis. yang terkunci), dan URL lama tidak boleh ikut pindah.
def sign_recording(chat_id: int, camera_id: str, message_id: int, secret: str, now: float) -> str:
    exp = _exp(now, RECORDING_TTL_S)
    return urlencode({"c": camera_id, "exp": exp, "sig": _hmac(f"recording:{chat_id}:{camera_id}:{message_id}:{exp}", secret)})


def verify_recording(chat_id: int, camera_id: str, message_id: int, exp: str, sig: str, secret: str, now: float) -> bool:
    return _verify(f"recording:{chat_id}:{camera_id}:{message_id}:{exp}", exp, sig, secret, now)
