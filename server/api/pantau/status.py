"""Status online kamera dan snapshot berkala.

MediaMTX memakai sourceOnDemand, jadi saat tidak ada penonton ia tidak tahu
status kamera. Modul ini mengecek sendiri: koneksi TCP singkat ke port RTSP
tiap ~60 detik, dan satu frame JPEG kecil tiap ~5 menit untuk tile live.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from pantau.cameras import CameraStore, rtsp_parts, scrub_rtsp

log = logging.getLogger("pantau.status")

SNAPSHOT_MAX_SIZE = (640, 360)
SNAPSHOT_QUALITY = 70

Reach = Callable[[str, int], Awaitable[bool]]
Grab = Callable[[str, Path], None]


@dataclass
class CameraStatus:
    online: bool | None = None
    checked_at: datetime | None = None
    snapshot_at: datetime | None = None


def rtsp_host_port(url: str) -> tuple[str, int]:
    _, _, hostport, _ = rtsp_parts(url)
    host, sep, port = hostport.rpartition(":")
    if sep and port.isdigit():
        return host, int(port)
    return hostport, 554


async def tcp_reachable(host: str, port: int, timeout_s: float = 3.0) -> bool:
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=timeout_s)
    except (OSError, TimeoutError):
        return False
    writer.close()
    try:
        await writer.wait_closed()
    except OSError:
        pass
    return True


def grab_snapshot(url: str, dest: Path, timeout_s: float = 8.0) -> None:
    import av  # impor di sini supaya modul ringan dimuat di tes

    deadline = time.monotonic() + timeout_s
    with av.open(url, options={"rtsp_transport": "tcp"}, timeout=timeout_s) as c:
        for frame in c.decode(video=0):
            image = frame.to_image()
            break
        else:
            raise RuntimeError("stream habis tanpa frame")
        if time.monotonic() > deadline:
            raise TimeoutError("snapshot terlalu lama")
    image.thumbnail(SNAPSHOT_MAX_SIZE)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".tmp")
    image.save(tmp, format="JPEG", quality=SNAPSHOT_QUALITY)
    os.replace(tmp, dest)


async def _wait(stop: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop.wait(), timeout=seconds)
    except TimeoutError:
        pass


class StatusTracker:
    def __init__(self, store: CameraStore, snapshot_dir: Path, reach: Reach = tcp_reachable, grab: Grab = grab_snapshot) -> None:
        self.store = store
        self.snapshot_dir = Path(snapshot_dir)
        self._reach = reach
        self._grab = grab
        self._status: dict[str, CameraStatus] = {}

    def get(self, camera_id: str) -> CameraStatus:
        return self._status.get(camera_id, CameraStatus())

    def snapshot_path(self, camera_id: str) -> Path:
        return self.snapshot_dir / f"{camera_id}.jpg"

    async def _check(self, camera_id: str, url: str) -> None:
        try:
            host, port = rtsp_host_port(url)
            online = bool(await self._reach(host, port))
        except Exception as e:  # noqa: BLE001
            log.warning("cek %s gagal: %s", camera_id, scrub_rtsp(str(e)))
            online = False
        status = self._status.setdefault(camera_id, CameraStatus())
        status.online = online
        status.checked_at = datetime.now(UTC)

    async def check_all(self) -> None:
        await asyncio.gather(*(self._check(c.id, c.main_url) for c in self.store.all()))

    async def snapshot_all(self) -> None:
        for cam in self.store.all():
            if self.get(cam.id).online is not True:
                continue
            try:
                await asyncio.to_thread(self._grab, cam.sub_source(), self.snapshot_path(cam.id))
            except Exception as e:  # noqa: BLE001
                log.warning("snapshot %s gagal: %s", cam.id, scrub_rtsp(f"{type(e).__name__}: {e}"))
                continue
            self._status.setdefault(cam.id, CameraStatus()).snapshot_at = datetime.now(UTC)

    async def run(self, probe_interval_s: float, snapshot_interval_s: float, stop: asyncio.Event) -> None:
        last_snapshot = float("-inf")
        while not stop.is_set():
            await self.check_all()
            if time.monotonic() - last_snapshot >= snapshot_interval_s:
                await self.snapshot_all()
                last_snapshot = time.monotonic()
            await _wait(stop, probe_interval_s)
