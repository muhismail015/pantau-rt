"""Sinkron daftar kamera ke MediaMTX lewat Control API (/v3/config/paths/...).

Konfigurasi path lewat API hanya ada di memori MediaMTX, jadi sinkron diulang
berkala: kalau MediaMTX restart, path kamera terpasang lagi tanpa restart api.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import threading
from dataclasses import dataclass

import httpx

from pantau.access import INTERNAL_USER
from pantau.cameras import Camera, CameraStore, rtsp_parts, scrub_rtsp

log = logging.getLogger("pantau.mediamtx")

PATH_DEFAULTS = {
    "sourceOnDemand": True,
    "sourceOnDemandStartTimeout": "10s",
    "sourceOnDemandCloseAfter": "10s",
    "rtspTransport": "tcp",
}
TRANSCODE_DEFAULTS = {
    "runOnDemandRestart": True,
    "runOnDemandStartTimeout": "15s",
    "runOnDemandCloseAfter": "10s",
}
# 640x360, 15 fps, ~600 kbps; GOP 15 frame = 1 detik supaya pas dengan segmen HLS 1 detik.
_FFMPEG_ARGS = (
    "-an -vf scale=640:360,fps=15 -c:v libx264 -preset veryfast -tune zerolatency "
    "-profile:v main -pix_fmt yuv420p -b:v 600k -maxrate 800k -bufsize 1600k -g 15"
)
_UNMANAGED = {"all", "all_others"}
_MAX_BACKOFF_S = 30.0


@dataclass
class SyncResult:
    upserted: int
    deleted: int


class MediaMTXError(Exception):
    pass


def _without_credentials(value: object) -> object:
    if isinstance(value, str) and value.startswith(("rtsp://", "rtsps://")):
        try:
            _, _, host, rest = rtsp_parts(value)
        except ValueError:
            return value
        return f"{value.split('://', 1)[0]}://{host}{rest}"
    return value


def _same(current: dict | None, desired: dict) -> bool:
    # MediaMTX 1.22 menyembunyikan kredensial di respons API ("<redacted>"),
    # jadi URL dibandingkan tanpa user:password.
    return bool(current) and all(
        _without_credentials(current.get(k)) == _without_credentials(v) for k, v in desired.items()
    )


def _fingerprint(conf: dict) -> str:
    return hashlib.sha256(json.dumps(conf, sort_keys=True).encode()).hexdigest()


def transcode_command(camera_id: str, internal_secret: str) -> str:
    """Perintah ffmpeg untuk runOnDemand: baca <id>/main dari MediaMTX sendiri, terbitkan 640x360."""
    base = f"rtsp://{INTERNAL_USER}:{internal_secret}@localhost:$RTSP_PORT"
    return (
        f"ffmpeg -hide_banner -loglevel error -rtsp_transport tcp -i {base}/{camera_id}/main "
        f"{_FFMPEG_ARGS} -f rtsp -rtsp_transport tcp {base}/$MTX_PATH"
    )


def desired_paths(cameras: list[Camera], internal_secret: str | None = None) -> dict[str, dict]:
    paths: dict[str, dict] = {}
    for c in cameras:
        paths[f"{c.id}/main"] = {"source": c.main_url, **PATH_DEFAULTS}
        if c.transcode_sub and internal_secret:
            paths[f"{c.id}/sub"] = {"source": "publisher", "runOnDemand": transcode_command(c.id, internal_secret), **TRANSCODE_DEFAULTS}
        else:
            if c.transcode_sub:
                log.warning("kamera %s minta transcode tapi PANTAU_INTERNAL_SECRET kosong; sub memakai stream kamera", c.id)
            paths[f"{c.id}/sub"] = {"source": c.sub_source(), **PATH_DEFAULTS}
    return paths


class MediaMTXClient:
    def __init__(self, base_url: str, http: httpx.AsyncClient | None = None, internal_secret: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.internal_secret = internal_secret
        # Sidik jari konfigurasi yang terakhir dipasang per path. Perubahan password
        # tidak terlihat dari respons MediaMTX, jadi dideteksi dari sini.
        self._applied: dict[str, str] = {}
        self._http = http or httpx.AsyncClient(timeout=10.0)

    async def aclose(self) -> None:
        await self._http.aclose()

    def _check(self, r: httpx.Response, what: str) -> None:
        if r.status_code >= 400:
            raise MediaMTXError(f"{what}: HTTP {r.status_code} {scrub_rtsp(r.text[:300])}")

    async def list_paths(self) -> dict[str, dict]:
        r = await self._http.get(f"{self.base_url}/v3/config/paths/list", params={"itemsPerPage": 1000})
        self._check(r, "list paths")
        return {item["name"]: item for item in r.json().get("items") or []}

    async def replace_path(self, name: str, body: dict) -> None:
        r = await self._http.post(f"{self.base_url}/v3/config/paths/replace/{name}", json=body)
        if r.status_code == 404:
            r = await self._http.post(f"{self.base_url}/v3/config/paths/add/{name}", json=body)
        self._check(r, f"pasang path {name}")

    async def delete_path(self, name: str) -> None:
        r = await self._http.delete(f"{self.base_url}/v3/config/paths/delete/{name}")
        if r.status_code != 404:
            self._check(r, f"hapus path {name}")

    async def kick_viewers(self, camera_ids: set[str]) -> int:
        """Putus sesi WebRTC dan HLS yang sedang menonton kamera ini.

        MediaMTX hanya memanggil hook auth saat sesi dibuka, jadi pencabutan akses tidak
        menghentikan tayangan yang sudah jalan. Penonton yang masih berhak tersambung lagi.
        """
        kicked = 0
        for kind in ("webrtcsessions", "hlssessions"):
            r = await self._http.get(f"{self.base_url}/v3/{kind}/list", params={"itemsPerPage": 1000})
            self._check(r, f"daftar {kind}")
            for item in r.json().get("items") or []:
                if str(item.get("path", "")).split("/", 1)[0] not in camera_ids:
                    continue
                k = await self._http.post(f"{self.base_url}/v3/{kind}/kick/{item['id']}")
                if k.status_code == 404:  # sesi sudah tutup sendiri
                    continue
                self._check(k, f"putus {kind}")
                kicked += 1
        return kicked

    async def sync(self, cameras: list[Camera]) -> SyncResult:
        desired = desired_paths(cameras, self.internal_secret)
        current = await self.list_paths()
        # Hanya path yang hilang atau berubah yang dipasang ulang, supaya penonton
        # yang sedang menonton path lain tidak ikut terputus.
        changed = [
            n for n, conf in desired.items()
            if not _same(current.get(n), conf) or self._applied.get(n) != _fingerprint(conf)
        ]
        for name in changed:
            await self.replace_path(name, desired[name])
            self._applied[name] = _fingerprint(desired[name])
        stale = [n for n in current if n not in desired and n not in _UNMANAGED]
        for name in stale:
            await self.delete_path(name)
            self._applied.pop(name, None)
        return SyncResult(upserted=len(changed), deleted=len(stale))


async def _wait(stop: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop.wait(), timeout=seconds)
    except TimeoutError:
        pass


async def _wait_or_wake(stop: asyncio.Event, wake: asyncio.Event | None, seconds: float) -> None:
    if wake is None:
        await _wait(stop, seconds)
        return
    waiters = [asyncio.ensure_future(stop.wait()), asyncio.ensure_future(wake.wait())]
    try:
        await asyncio.wait(waiters, timeout=seconds, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for w in waiters:
            w.cancel()
    wake.clear()


async def sync_forever(
    client: MediaMTXClient,
    store: CameraStore,
    interval_s: float,
    stop: asyncio.Event,
    wake: asyncio.Event | None = None,
) -> None:
    """Samakan path MediaMTX dengan daftar kamera; `wake` dipakai Kelola untuk sinkron saat itu juga."""
    backoff = 2.0
    while not stop.is_set():
        try:
            res = await client.sync(store.all())
            if res.upserted or res.deleted:
                log.info("sync ok: %d path dipasang, %d dihapus", res.upserted, res.deleted)
            backoff = 2.0
            await _wait_or_wake(stop, wake, interval_s)
        except Exception as e:  # noqa: BLE001 - loop tidak boleh mati
            log.warning("sync MediaMTX gagal, coba lagi %.0f detik: %s", backoff, scrub_rtsp(f"{type(e).__name__}: {e}"))
            await _wait(stop, backoff)
            backoff = min(backoff * 2, _MAX_BACKOFF_S)


class SessionRevoker:
    """Antrean kamera yang aksesnya dicabut; `run` memutus sesi penontonnya di latar.

    `revoke` aman dipanggil dari rute sync (thread pool) maupun async.
    """

    def __init__(self) -> None:
        self._pending: set[str] = set()
        self._lock = threading.Lock()
        self._event: asyncio.Event | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def revoke(self, camera_ids: set[str]) -> None:
        if not camera_ids:
            return
        with self._lock:
            self._pending |= set(camera_ids)
            loop, event = self._loop, self._event
        if loop is not None and event is not None:
            loop.call_soon_threadsafe(event.set)

    async def run(self, client: MediaMTXClient, stop: asyncio.Event) -> None:
        with self._lock:
            self._loop, self._event = asyncio.get_running_loop(), asyncio.Event()
            event = self._event
            if self._pending:
                event.set()
        try:
            while not stop.is_set():
                await _wait_or_wake(stop, event, 3600)
                event.clear()
                with self._lock:
                    ids, self._pending = self._pending, set()
                if not ids:
                    continue
                try:
                    n = await client.kick_viewers(ids)
                    if n:
                        log.info("Akses dicabut: %d sesi penonton diputus (%s)", n, ", ".join(sorted(ids)))
                except Exception as e:  # noqa: BLE001
                    log.warning("Gagal memutus sesi penonton: %s", scrub_rtsp(str(e)))
        finally:
            with self._lock:
                self._loop = self._event = None
