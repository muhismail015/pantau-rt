"""Keputusan akses untuk hook auth MediaMTX."""

from __future__ import annotations

import hmac
import ipaddress
import re
from dataclasses import dataclass
from typing import Literal
from urllib.parse import parse_qs

from pantau.cameras import CAMERA_ID_PATTERN, Camera, CameraStore
from pantau.identity import Identity, Viewer

Variant = Literal["main", "sub"]

# Akun yang dipakai ffmpeg di dalam container MediaMTX untuk membuat sub-stream 640x360.
INTERNAL_USER = "pantau-internal"

_PATH_RE = re.compile(CAMERA_ID_PATTERN[:-1] + r"/(main|sub)$")


@dataclass(frozen=True)
class AuthRequest:
    action: str
    path: str
    token: str | None = None  # dari header Authorization: Bearer (hls.js, WHEP)
    user: str = ""
    password: str = ""
    ip: str = ""  # alamat pembaca/penerbit menurut MediaMTX
    query: str = ""  # query string mentah; pemutar HLS bawaan Safari mengirim ?token=


def parse_path(path: str) -> tuple[str, Variant] | None:
    if not _PATH_RE.fullmatch(path):
        return None
    camera_id, variant = path.split("/")
    return camera_id, variant  # type: ignore[return-value]


def _is_loopback(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_loopback


def _is_internal(req: AuthRequest, internal_secret: str | None) -> bool:
    # ffmpeg transcode berjalan di dalam container MediaMTX dan tersambung lewat localhost.
    # Dari alamat lain akun ini ditolak, jadi sandi yang bocor tidak membuka kamera privat lewat /stream/.
    if not internal_secret or req.user != INTERNAL_USER or not _is_loopback(req.ip):
        return False
    return hmac.compare_digest(req.password.encode(), internal_secret.encode())


def can_view(viewer: Viewer | None, camera: Camera, variant: Variant) -> bool:
    """Satu aturan akses untuk daftar kamera, gambar diam, dan hook MediaMTX.

    Batas "main hanya lewat pintu lokal" dijaga nginx dan API, karena hook tidak tahu pintu masuknya.
    """
    if viewer is None:
        return variant == "sub" and camera.visible_to_public()
    if viewer.is_admin:
        return True
    return camera.visible_to_public() or camera.id in viewer.allowed_camera_ids


def _token(req: AuthRequest) -> str | None:
    if req.token:
        return req.token
    values = parse_qs(req.query).get("token")
    return values[0] if values else None


def is_allowed(
    req: AuthRequest,
    store: CameraStore,
    internal_secret: str | None = None,
    identity: Identity | None = None,
) -> bool:
    parsed = parse_path(req.path)
    if parsed is None:
        return False
    camera_id, variant = parsed
    camera = store.get(camera_id)
    if camera is None:
        return False

    if _is_internal(req, internal_secret):
        if req.action == "read":
            return True
        return req.action == "publish" and variant == "sub" and camera.transcode_sub

    if req.action != "read":
        return False
    token = _token(req)
    # Token tidak sah diperlakukan sebagai publik: kamera publik tetap bisa ditonton.
    viewer = identity.viewer_from_token(token) if token and identity is not None else None
    return can_view(viewer, camera, variant)
