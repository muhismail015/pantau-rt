"""Cache disk untuk foto dan video yang diambil dari Telegram saat diminta."""

from __future__ import annotations

import asyncio
import os
import shutil
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Any, Literal

Variant = Literal["full", "thumb"]
Progress = Callable[[int, int], None]  # (byte diterima, total byte)
Fetch = Callable[[int, Variant, Path, Progress], Awaitable[None]]  # menulis file lengkap ke path yang diberikan

CHUNK = 64 * 1024
POLL_S = 0.05


class MediaFetchError(Exception):
    pass


async def _replace(src: Path, dst: Path) -> None:
    # Di Windows (tes lokal) nama file tak bisa diganti selagi pembaca stream membukanya sesaat.
    for _ in range(40):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            await asyncio.sleep(POLL_S / 2)
    os.replace(src, dst)


class MediaCache:
    """File yang paling lama tidak diakses dibuang lebih dulu saat total melewati batas.

    Waktu akses disimpan di mtime, karena atime sering mati di sistem file server.
    """

    def __init__(self, root: Path, limit_bytes: int, max_concurrent: int = 3) -> None:
        self.root = Path(root)
        self.limit_bytes = limit_bytes
        self._pending: dict[str, asyncio.Task[Path]] = {}
        # Hanya untuk unduhan yang sedang berjalan; None = masih menunggu giliran (semaphore).
        self._progress: dict[str, tuple[int, int] | None] = {}
        self._max_concurrent = max_concurrent
        self._semaphore: asyncio.Semaphore | None = None

    async def path(self, message_id: int, variant: Variant, fetch: Fetch) -> Path:
        name = f"{message_id}-{variant}"
        final = self.root / name
        if final.is_file():
            os.utime(final)
            return final
        return await asyncio.shield(self.start(message_id, variant, fetch))

    def start(self, message_id: int, variant: Variant, fetch: Fetch) -> asyncio.Task[Path]:
        """Mulai unduhan (bila belum berjalan) tanpa menunggunya.

        Satu unduhan per file, sebagai task tersendiri: penonton yang menutup dialog
        tidak membatalkan unduhan yang juga ditunggu penonton lain.
        """
        name = f"{message_id}-{variant}"
        task = self._pending.get(name)
        if task is None:
            task = asyncio.create_task(self._run(name, message_id, variant, self.root / name, fetch))
            self._pending[name] = task
        return task

    async def wait_size(self, message_id: int, variant: Variant) -> int | None:
        """Ukuran file yang sedang diunduh, begitu sumbernya memberi tahu; None bila unduhan sudah berakhir."""
        name = f"{message_id}-{variant}"
        while name in self._pending:
            got = self._progress.get(name)
            if got is not None and got[1] > 0:
                return got[1]
            await asyncio.sleep(POLL_S)
        return None

    async def stream(self, message_id: int, variant: Variant, first: int, last: int) -> AsyncIterator[bytes]:
        """Byte first..last (inklusif) dari file yang mungkin masih diunduh: menunggu byte yang belum datang.

        Unduhan menulis berurutan ke .part lalu mengganti namanya, jadi baca .part selama ada, lalu file jadinya.
        """
        name = f"{message_id}-{variant}"
        final = self.root / name
        part = final.with_name(name + ".part")
        pos = first
        while pos <= last:
            src = final if final.is_file() else part
            try:
                with open(src, "rb") as f:
                    f.seek(pos)
                    data = f.read(min(CHUNK, last - pos + 1))
            except FileNotFoundError:
                data = b""
            if data:
                pos += len(data)
                yield data
                continue
            if name not in self._pending and not final.is_file():
                raise MediaFetchError("unduhan berhenti")
            await asyncio.sleep(POLL_S)

    def status(self, message_id: int, variant: Variant) -> dict[str, Any]:
        """Keadaan unduhan untuk tampilan memuat. Tidak memicu unduhan."""
        name = f"{message_id}-{variant}"
        if name in self._progress:
            got = self._progress[name]
            if got is None:
                return {"state": "queued", "received": 0, "total": 0}
            return {"state": "downloading", "received": got[0], "total": got[1]}
        state = "ready" if (self.root / name).is_file() else "idle"
        return {"state": state, "received": 0, "total": 0}

    async def _run(self, name: str, message_id: int, variant: Variant, final: Path, fetch: Fetch) -> Path:
        self._progress[name] = None
        try:
            return await self._download(name, message_id, variant, final, fetch)
        except Exception as e:
            raise MediaFetchError(type(e).__name__) from e
        finally:
            self._pending.pop(name, None)
            self._progress.pop(name, None)

    async def _download(self, name: str, message_id: int, variant: Variant, final: Path, fetch: Fetch) -> Path:
        if self._semaphore is None:
            self._semaphore = asyncio.Semaphore(self._max_concurrent)
        self.root.mkdir(parents=True, exist_ok=True)
        part = final.with_name(final.name + ".part")

        def report(received: int, total: int) -> None:
            self._progress[name] = (received, total)

        async with self._semaphore:
            self._progress[name] = (0, 0)
            try:
                await fetch(message_id, variant, part, report)
                await _replace(part, final)
            except BaseException:
                part.unlink(missing_ok=True)
                raise
        self._evict(keep=final)
        return final

    def _evict(self, keep: Path) -> None:
        files = [p for p in self.root.iterdir() if p.is_file() and not p.name.endswith(".part")]
        total = sum(p.stat().st_size for p in files)
        for p in sorted(files, key=lambda f: f.stat().st_mtime):
            if total <= self.limit_bytes:
                break
            if p == keep:
                continue
            total -= p.stat().st_size
            p.unlink(missing_ok=True)

    def clear(self) -> None:
        if self.root.exists():
            shutil.rmtree(self.root)
        self.root.mkdir(parents=True, exist_ok=True)
