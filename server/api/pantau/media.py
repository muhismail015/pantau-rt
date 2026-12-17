"""Cache disk untuk foto dan video yang diambil dari Telegram saat diminta."""

from __future__ import annotations

import asyncio
import os
import shutil
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Literal

Variant = Literal["full", "thumb"]
Fetch = Callable[[int, Variant, Path], Awaitable[None]]  # menulis file lengkap ke path yang diberikan


class MediaFetchError(Exception):
    pass


class MediaCache:
    """File yang paling lama tidak diakses dibuang lebih dulu saat total melewati batas.

    Waktu akses disimpan di mtime, karena atime sering mati di sistem file server.
    """

    def __init__(self, root: Path, limit_bytes: int, max_concurrent: int = 3) -> None:
        self.root = Path(root)
        self.limit_bytes = limit_bytes
        self._pending: dict[str, asyncio.Task[Path]] = {}
        self._max_concurrent = max_concurrent
        self._semaphore: asyncio.Semaphore | None = None

    async def path(self, message_id: int, variant: Variant, fetch: Fetch) -> Path:
        name = f"{message_id}-{variant}"
        final = self.root / name
        if final.is_file():
            os.utime(final)
            return final
        # Satu unduhan per file, sebagai task tersendiri: penonton yang menutup dialog
        # tidak membatalkan unduhan yang juga ditunggu penonton lain.
        task = self._pending.get(name)
        if task is None:
            task = asyncio.create_task(self._run(name, message_id, variant, final, fetch))
            self._pending[name] = task
        return await asyncio.shield(task)

    async def _run(self, name: str, message_id: int, variant: Variant, final: Path, fetch: Fetch) -> Path:
        try:
            return await self._download(message_id, variant, final, fetch)
        except Exception as e:
            raise MediaFetchError(type(e).__name__) from e
        finally:
            self._pending.pop(name, None)

    async def _download(self, message_id: int, variant: Variant, final: Path, fetch: Fetch) -> Path:
        if self._semaphore is None:
            self._semaphore = asyncio.Semaphore(self._max_concurrent)
        self.root.mkdir(parents=True, exist_ok=True)
        part = final.with_name(final.name + ".part")
        async with self._semaphore:
            try:
                await fetch(message_id, variant, part)
                os.replace(part, final)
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
