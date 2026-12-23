import asyncio
import os

import pytest

from pantau.media import MediaCache, MediaFetchError


class Fetcher:
    def __init__(self, size=10, fail=False, delay=0.0):
        self.calls = []
        self.size, self.fail, self.delay = size, fail, delay

    async def __call__(self, message_id, variant, dest, progress):
        self.calls.append((message_id, variant))
        await asyncio.sleep(self.delay)
        dest.write_bytes(b"x" * (self.size // 2))
        if self.fail:
            raise ConnectionError("putus")
        with open(dest, "ab") as f:
            f.write(b"x" * (self.size - self.size // 2))


async def test_miss_fetches_then_hit_reuses(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Fetcher()
    p1 = await cache.path(1, "full", fetch)
    p2 = await cache.path(1, "full", fetch)
    assert p1 == p2 and p1.read_bytes() == b"x" * 10
    assert fetch.calls == [(1, "full")]
    await cache.path(1, "thumb", fetch)
    assert len(fetch.calls) == 2


async def test_concurrent_requests_single_fetch(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Fetcher(delay=0.05)
    paths = await asyncio.gather(*(cache.path(7, "full", fetch) for _ in range(5)))
    assert len(set(paths)) == 1
    assert len(fetch.calls) == 1


async def test_failed_fetch_leaves_no_file_and_retries(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Fetcher(fail=True)
    with pytest.raises(MediaFetchError):
        await cache.path(3, "full", fetch)
    assert list(tmp_path.iterdir()) == []
    fetch.fail = False
    assert (await cache.path(3, "full", fetch)).is_file()
    assert len(fetch.calls) == 2


async def test_failed_fetch_reaches_all_waiters(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Fetcher(fail=True, delay=0.05)
    results = await asyncio.gather(*(cache.path(3, "full", fetch) for _ in range(3)), return_exceptions=True)
    assert all(isinstance(r, MediaFetchError) for r in results)
    assert len(fetch.calls) == 1


async def test_evicts_least_recently_used(tmp_path):
    cache, fetch = MediaCache(tmp_path, 25), Fetcher()
    p1 = await cache.path(1, "full", fetch)
    os.utime(p1, (1000, 1000))
    p2 = await cache.path(2, "full", fetch)
    os.utime(p2, (2000, 2000))
    await cache.path(1, "full", fetch)  # dipakai lagi -> paling baru
    p3 = await cache.path(3, "full", fetch)
    assert p1.exists() and p3.exists() and not p2.exists()


async def test_never_evicts_file_just_written(tmp_path):
    cache = MediaCache(tmp_path, 5)
    assert (await cache.path(1, "full", Fetcher())).exists()


async def test_clear(tmp_path):
    cache = MediaCache(tmp_path / "c", 1000)
    await cache.path(1, "full", Fetcher())
    cache.clear()
    assert list((tmp_path / "c").iterdir()) == []


async def test_status_reports_idle_then_progress_then_ready(tmp_path):
    cache = MediaCache(tmp_path, 1000)
    assert cache.status(9, "full") == {"state": "idle", "received": 0, "total": 0}
    halfway, release = asyncio.Event(), asyncio.Event()

    async def slow(message_id, variant, dest, progress):
        progress(40, 100)
        halfway.set()
        await release.wait()
        dest.write_bytes(b"x" * 100)

    task = asyncio.create_task(cache.path(9, "full", slow))
    await halfway.wait()
    assert cache.status(9, "full") == {"state": "downloading", "received": 40, "total": 100}
    release.set()
    await task
    assert cache.status(9, "full") == {"state": "ready", "received": 0, "total": 0}


async def test_status_queued_while_waiting_for_a_download_slot(tmp_path):
    cache = MediaCache(tmp_path, 1000, max_concurrent=1)
    started, release = asyncio.Event(), asyncio.Event()

    async def blocking(message_id, variant, dest, progress):
        started.set()
        await release.wait()
        dest.write_bytes(b"x")

    first = asyncio.create_task(cache.path(1, "full", blocking))
    await started.wait()
    second = asyncio.create_task(cache.path(2, "full", blocking))
    for _ in range(5):  # beri giliran sampai unduhan kedua sampai di antrean
        await asyncio.sleep(0)
    assert cache.status(2, "full")["state"] == "queued"
    release.set()
    await asyncio.gather(first, second)


async def test_status_forgets_failed_download(tmp_path):
    cache = MediaCache(tmp_path, 1000)
    with pytest.raises(MediaFetchError):
        await cache.path(3, "full", Fetcher(fail=True))
    assert cache.status(3, "full")["state"] == "idle"


class Gated:
    """Menulis separuh file, melapor ukurannya, lalu menunggu gerbang dibuka sebelum menulis sisanya."""

    def __init__(self, fail=False):
        self.gate = asyncio.Event()
        self.fail = fail

    async def __call__(self, message_id, variant, dest, progress):
        dest.write_bytes(b"abcd")
        progress(4, 8)
        await self.gate.wait()
        if self.fail:
            raise ConnectionError("putus")
        with open(dest, "ab") as f:
            f.write(b"efgh")


async def _collect(gen):
    return b"".join([chunk async for chunk in gen])


async def test_stream_serves_bytes_before_download_finishes(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Gated()
    cache.start(1, "full", fetch)
    assert await cache.wait_size(1, "full") == 8
    assert await _collect(cache.stream(1, "full", 0, 3)) == b"abcd"
    assert cache.status(1, "full")["state"] == "downloading"
    reader = asyncio.create_task(_collect(cache.stream(1, "full", 2, 7)))
    await asyncio.sleep(0.05)
    assert not reader.done()  # menunggu byte yang belum datang
    fetch.gate.set()
    assert await reader == b"cdefgh"
    assert (tmp_path / "1-full").read_bytes() == b"abcdefgh"


async def test_wait_size_is_none_once_download_finished(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Gated()
    cache.start(2, "full", fetch)
    fetch.gate.set()
    await cache.path(2, "full", fetch)
    assert await cache.wait_size(2, "full") is None


async def test_stream_raises_when_download_fails(tmp_path):
    cache, fetch = MediaCache(tmp_path, 1000), Gated(fail=True)
    cache.start(3, "full", fetch)
    await cache.wait_size(3, "full")
    got = bytearray()

    async def read():
        async for chunk in cache.stream(3, "full", 0, 7):
            got.extend(chunk)

    reader = asyncio.create_task(read())
    await asyncio.sleep(0.05)
    fetch.gate.set()
    with pytest.raises(MediaFetchError):
        await reader
    assert bytes(got) == b"abcd"
