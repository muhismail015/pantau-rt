"""Kelola kamera dari dashboard admin."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Response

from pantau.cameras import Camera, CameraPatch, CameraStore, CameraStoreError, mask_rtsp, scrub_rtsp, slugify_id
from pantau.guards import admin_dependency
from pantau.identity import Identity, Revoker, UserDirectory
from pantau.probe import ProbeResult, probe_url
from pantau.status import StatusTracker

log = logging.getLogger("pantau")

Probe = Callable[..., ProbeResult]
TEST_TIMEOUT_S = 10.0
PLAYABLE_CODECS = {"h264"}


def _admin_json(c: Camera, status: StatusTracker) -> dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "mainUrl": mask_rtsp(c.main_url),
        "subUrl": mask_rtsp(c.sub_url) if c.sub_url else None,
        "isPublic": c.is_public,
        "lockedPrivate": c.locked_private,
        "transcodeSub": c.transcode_sub,
        "lat": c.lat,
        "lng": c.lng,
        "online": status.get(c.id).online,
        "telegramTopic": c.telegram_topic,
    }


def _rtsp_or_422(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.startswith(("rtsp://", "rtsps://")):
        raise HTTPException(422, f"{field} harus diawali rtsp://")
    return value


def _name_or_422(value: Any) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 60:
        raise HTTPException(422, "Nama kamera wajib diisi, maksimal 60 karakter")
    return value.strip()


def _topic_or_422(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise HTTPException(422, "Topik Telegram tidak valid")
    return value


_PROBE_REASONS: tuple[tuple[tuple[str, ...], str], ...] = (
    (("401", "unauthorized", "authoriz", "403 forbidden"), "Username atau password kamera salah."),
    (("404", "not found"), "Alamat stream tidak ditemukan. Cek bagian setelah nomor port."),
    (("refused",), "Kamera menolak sambungan. Cek nomor port, biasanya 554."),
    (("timed out", "timeout", "tidak ada jawaban"), "Kamera tidak menjawab. Cek alamat IP dan pastikan kamera menyala."),
    (("tidak ada stream video",), "Kamera tersambung tapi tidak mengirim video."),
)


def explain_probe_error(error: str | None) -> str:
    """Pesan untuk admin. Teks mentah dari PyAV hanya masuk log, karena tidak bisa ditindaklanjuti."""
    text = (error or "").lower()
    for needles, message in _PROBE_REASONS:
        if any(n in text for n in needles):
            return message
    return "Kamera tidak terjangkau. Cek alamat dan pastikan kamera menyala."


def admin_cameras_router(
    identity: Identity,
    store: CameraStore,
    status: StatusTracker,
    directory: UserDirectory | None,
    wake: asyncio.Event,
    probe: Probe = probe_url,
    revoker: Revoker | None = None,
) -> APIRouter:
    router = APIRouter(prefix="/api/admin/cameras", dependencies=[Depends(admin_dependency(identity))])

    def ensure_topic_free(topic: int | None, camera_id: str | None) -> None:
        if topic is None:
            return
        for other in store.all():
            if other.telegram_topic == topic and other.id != camera_id:
                raise HTTPException(409, f"Topik ini sudah dipakai kamera {other.name}")

    def get_or_404(camera_id: str) -> Camera:
        cam = store.get(camera_id)
        if cam is None:
            raise HTTPException(404, "Kamera tidak ditemukan")
        return cam

    @router.get("")
    async def list_cameras() -> list[dict[str, Any]]:
        return [_admin_json(c, status) for c in store.all()]

    @router.post("", status_code=201)
    async def create_camera(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        name = _name_or_422(payload.get("name"))
        main_url = _rtsp_or_422(payload.get("mainUrl"), "URL utama")
        sub_url = payload.get("subUrl") or None
        if sub_url is not None:
            sub_url = _rtsp_or_422(sub_url, "URL sub")
        topic = _topic_or_422(payload.get("telegramTopic"))
        ensure_topic_free(topic, None)
        camera_id = slugify_id(name, {c.id for c in store.all()})
        try:
            cam = store.add(Camera(
                id=camera_id, name=name, main_url=main_url, sub_url=sub_url,
                transcode_sub=bool(payload.get("transcodeSub", False)),
                telegram_topic=topic,
            ))
        except CameraStoreError as e:
            raise HTTPException(422, scrub_rtsp(str(e))) from None
        wake.set()
        log.info("kamera %s ditambahkan", cam.id)
        return _admin_json(cam, status)

    @router.patch("/{camera_id}")
    async def update_camera(camera_id: str, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        cam = get_or_404(camera_id)
        fields: dict[str, Any] = {}
        if "name" in payload:
            fields["name"] = _name_or_422(payload["name"])
        if payload.get("mainUrl"):  # kosong berarti tidak diubah
            fields["main_url"] = _rtsp_or_422(payload["mainUrl"], "URL utama")
        if "subUrl" in payload:
            if payload["subUrl"] is None:
                fields["sub_url"] = None
            elif payload["subUrl"] != "":
                fields["sub_url"] = _rtsp_or_422(payload["subUrl"], "URL sub")
        if "transcodeSub" in payload:
            fields["transcode_sub"] = bool(payload["transcodeSub"])
        if "telegramTopic" in payload:
            fields["telegram_topic"] = _topic_or_422(payload["telegramTopic"])
            ensure_topic_free(fields["telegram_topic"], camera_id)

        locked = cam.locked_private
        if "lockedPrivate" in payload:
            want = bool(payload["lockedPrivate"])
            if locked and not want and payload.get("confirmUnlock") is not True:
                raise HTTPException(409, "Konfirmasi dulu untuk melepas kunci privat")
            locked = want
            fields["locked_private"] = want
            if want:
                fields["is_public"] = False
        if "isPublic" in payload:
            want_public = bool(payload["isPublic"])
            if want_public and locked:
                raise HTTPException(409, "Lepas kunci privat dulu")
            fields["is_public"] = want_public

        try:
            updated = store.update(camera_id, CameraPatch(**fields))
        except CameraStoreError as e:
            raise HTTPException(422, scrub_rtsp(str(e))) from None
        wake.set()
        if cam.visible_to_public() and not updated.visible_to_public() and revoker is not None:
            revoker.revoke({camera_id})  # penonton publik yang sedang menonton harus diputus
        return _admin_json(updated, status)

    @router.delete("/{camera_id}", status_code=204)
    async def delete_camera(camera_id: str) -> Response:
        get_or_404(camera_id)
        store.delete(camera_id)
        status.snapshot_path(camera_id).unlink(missing_ok=True)
        wake.set()
        if directory is not None:
            try:
                await asyncio.to_thread(directory.remove_camera, camera_id)
            except Exception as e:  # noqa: BLE001 - id yang tertinggal di izin diabaikan saat dibaca
                log.warning("izin kamera %s belum terhapus dari user: %s", camera_id, type(e).__name__)
        log.info("kamera %s dihapus", camera_id)
        return Response(status_code=204)

    @router.post("/test")
    async def test_camera(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if payload.get("mainUrl"):
            url = _rtsp_or_422(payload["mainUrl"], "URL utama")
        elif payload.get("id"):
            url = get_or_404(str(payload["id"])).main_url
        else:
            raise HTTPException(422, "Isi URL utama dulu")
        try:
            result = await asyncio.wait_for(asyncio.to_thread(probe, url, TEST_TIMEOUT_S), TEST_TIMEOUT_S + 2)
        except TimeoutError:
            result = ProbeResult(ok=False, error="tidak ada jawaban dalam 10 detik")
        if not result.ok:
            log.info("Tes koneksi gagal: %s", scrub_rtsp(result.error or "tanpa keterangan"))
            return {
                "reachable": False, "codec": None, "width": None, "height": None, "playable": False,
                "message": explain_probe_error(result.error),
            }
        playable = (result.codec or "") in PLAYABLE_CODECS
        return {
            "reachable": True,
            "codec": result.codec,
            "width": result.width,
            "height": result.height,
            "playable": playable,
            "message": "Bisa diputar browser" if playable
            else "Codec ini tidak bisa diputar browser, pakai H.264 di pengaturan kamera",
        }

    return router
