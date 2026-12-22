"""Pemindai grup Telegram: mencatat foto dan video dari bot ke katalog.

Riwayat dibaca dari pesan terbaru mundur ke yang terlama (rekaman hari ini muncul dulu), dengan titik
lanjut di katalog supaya restart tidak mengulang dari awal. Pesan baru masuk lewat event.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from pantau.catalog import Catalog, Kind, Record
from pantau.events import parse_label
from pantau.media import MediaCache, Progress, Variant

log = logging.getLogger("pantau")

CURSOR_EVERY = 100
CONNECT_TIMEOUT_S = 60  # Telethon bisa menunggu balasan selamanya; lewat batas ini sesi diulang
_AUTH_ERRORS = {"AuthKeyUnregisteredError", "SessionRevokedError", "AuthKeyError", "SourceUnauthorized"}
_RETRY_MESSAGE = "Gagal tersambung ke Telegram, dicoba lagi sebentar lagi."
_REVOKED_MESSAGE = "Sesi Telegram tidak berlaku lagi. Jalankan login ulang."


class SourceUnauthorized(Exception):
    """Sesi ada tapi tidak lagi diizinkan Telegram."""


@dataclass(frozen=True)
class Incoming:
    message_id: int
    topic_id: int | None
    kind: Kind | None  # None = bukan foto/video
    taken_at: float
    from_bot: bool
    caption: str = ""
    size: int | None = None
    duration: float | None = None
    width: int | None = None
    height: int | None = None


@dataclass(frozen=True)
class GroupInfo:
    chat_id: int
    title: str


class Source(Protocol):
    async def connect(self) -> GroupInfo: ...
    async def topics(self) -> dict[int, str]: ...
    def history(self, *, offset_id: int = 0, min_id: int = 0, newest_first: bool = True) -> AsyncIterator[Incoming]: ...
    def on_new(self, callback: Callable[[Incoming], Awaitable[None]]) -> None: ...
    def on_deleted(self, callback: Callable[[list[int]], Awaitable[None]]) -> None: ...
    async def download(self, message_id: int, variant: Variant, dest: Path, progress: Progress | None = None) -> None: ...
    def still_configured(self) -> bool: ...
    async def disconnect(self) -> None: ...


ScanState = Literal["disconnected", "scanning", "ready", "error"]


@dataclass
class ScanStatus:
    state: ScanState = "disconnected"
    message: str | None = None  # kalimat untuk admin, tanpa detail teknis


class _Logout(Exception):
    pass


async def _sleep_or_stop(stop: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop.wait(), timeout=seconds)
    except TimeoutError:
        pass


class Scanner:
    def __init__(
        self,
        catalog: Catalog,
        cache: MediaCache,
        source_factory: Callable[[], Source | None],
        poll_s: float = 30,
        topics_refresh_s: float = 600,
    ) -> None:
        self.catalog = catalog
        self.cache = cache
        self.source_factory = source_factory
        self.poll_s = poll_s
        self.topics_refresh_s = topics_refresh_s
        self.connect_timeout_s: float = CONNECT_TIMEOUT_S
        self.status = ScanStatus()
        self.topics: dict[int, str] = {}
        self.source: Source | None = None

    @property
    def chat_id(self) -> int | None:
        raw = self.catalog.get_state("chat_id")
        return int(raw) if raw else None

    async def handle(self, m: Incoming) -> None:
        if m.kind is None:
            return
        if not m.from_bot:
            self.catalog.bump_state("skipped_non_bot")
            return
        self.catalog.add([Record(
            message_id=m.message_id, topic_id=m.topic_id, kind=m.kind, taken_at=m.taken_at,
            label=parse_label(m.caption), size=m.size, duration=m.duration, width=m.width,
            height=m.height, caption=m.caption,
        )])

    async def _deleted(self, ids: list[int]) -> None:
        self.catalog.delete(ids)

    async def run(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            source = self.source_factory()
            if source is None:
                self.status = ScanStatus("disconnected", self.status.message if self.status.state == "disconnected" else None)
                await _sleep_or_stop(stop, self.poll_s)
                continue
            try:
                await self._session(source, stop)
            except _Logout:
                self.status = ScanStatus("disconnected")
            except Exception as e:  # noqa: BLE001 - pemindai harus terus mencoba, sisa Pantau tetap jalan
                name = type(e).__name__
                log.warning("Pemindai Telegram berhenti: %s", name)
                if name in _AUTH_ERRORS:
                    self.status = ScanStatus("disconnected", _REVOKED_MESSAGE)
                else:
                    self.status = ScanStatus("error", _RETRY_MESSAGE)
                await self._disconnect(source)
                await _sleep_or_stop(stop, self.poll_s * 2)
                continue
            await self._disconnect(source)

    async def _disconnect(self, source: Source) -> None:
        self.source = None
        try:
            await source.disconnect()
        except Exception as e:  # noqa: BLE001
            log.info("Memutus Telegram gagal: %s", type(e).__name__)

    async def _session(self, source: Source, stop: asyncio.Event) -> None:
        async with asyncio.timeout(self.connect_timeout_s):
            info = await source.connect()
            topics = await source.topics()
        log.info("Tersambung ke grup Telegram")
        if self.catalog.get_state("chat_id") != str(info.chat_id):
            if self.catalog.get_state("chat_id") is not None:
                log.info("Grup Telegram berganti: katalog dan cache dikosongkan")
            self.catalog.clear()
            self.cache.clear()
            self.catalog.set_state("chat_id", str(info.chat_id))
        self.catalog.set_state("chat_title", info.title)
        self.topics = topics
        source.on_new(self.handle)
        source.on_deleted(self._deleted)
        self.source = source

        backfill_done = self.catalog.get_state("backfill_done") == "1"
        self.status = ScanStatus("ready" if backfill_done else "scanning")

        newest = self.catalog.newest_message_id()
        if newest is not None:
            async for m in source.history(min_id=newest, newest_first=False):
                if stop.is_set():
                    return
                await self.handle(m)

        if not backfill_done:
            if not await self._backfill(source, stop):
                return
            log.info("Pemindaian riwayat Telegram selesai: %d pesan tercatat", self.catalog.count())

        self.status = ScanStatus("ready")
        last_topics = time.monotonic()
        while not stop.is_set():
            await _sleep_or_stop(stop, self.poll_s)
            if stop.is_set():
                return
            if not source.still_configured():
                log.info("Telegram dilepas (logout)")
                raise _Logout
            if time.monotonic() - last_topics >= self.topics_refresh_s:
                async with asyncio.timeout(self.connect_timeout_s):
                    self.topics = await source.topics()
                last_topics = time.monotonic()

    async def _backfill(self, source: Source, stop: asyncio.Event) -> bool:
        """True bila riwayat habis terbaca, False bila dihentikan."""
        cursor = int(self.catalog.get_state("backfill_cursor") or 0)
        seen = 0
        last_id: int | None = None
        async for m in source.history(offset_id=cursor):
            if stop.is_set() or not source.still_configured():
                break
            await self.handle(m)
            last_id = m.message_id
            seen += 1
            if seen % CURSOR_EVERY == 0:
                self.catalog.set_state("backfill_cursor", str(last_id))
                log.info("Pemindaian riwayat Telegram: %d pesan tercatat", self.catalog.count())
        else:
            if last_id is not None:
                self.catalog.set_state("backfill_cursor", str(last_id))
            self.catalog.set_state("backfill_done", "1")
            return True
        if last_id is not None:
            self.catalog.set_state("backfill_cursor", str(last_id))
        return False
