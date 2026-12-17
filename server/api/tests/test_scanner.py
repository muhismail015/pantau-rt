import asyncio

from pantau.catalog import Catalog, Record
from pantau.media import MediaCache
from pantau.scanner import Incoming, Scanner
from tests.fakes import FakeSource


def msg(mid, kind="photo", bot=True, topic=2, caption="🚨📸 Peringatan: Terdeteksi person di mushola_depan!"):
    return Incoming(message_id=mid, topic_id=topic, kind=kind, taken_at=1000.0 + mid, from_bot=bot, caption=caption)


class Env:
    def __init__(self, tmp_path, source):
        self.catalog = Catalog(tmp_path / "r.db")
        self.cache = MediaCache(tmp_path / "cache", 10_000)
        self.source = source
        self.scanner = Scanner(self.catalog, self.cache, lambda: self.source, poll_s=0.01)

    async def run_until(self, pred, timeout=2.0):
        stop = asyncio.Event()
        task = asyncio.create_task(self.scanner.run(stop))
        try:
            async with asyncio.timeout(timeout):
                while not pred():
                    await asyncio.sleep(0.005)
        finally:
            stop.set()
            await asyncio.wait_for(task, 1)


async def test_no_source_is_disconnected(tmp_path):
    env = Env(tmp_path, None)
    await env.run_until(lambda: True)
    await asyncio.sleep(0.03)
    assert env.scanner.status.state == "disconnected"


async def test_backfill_newest_first_records_only_bot_media(tmp_path):
    src = FakeSource([msg(1), msg(2, kind="video"), msg(3, bot=False), msg(4, kind=None), msg(5)])
    env = Env(tmp_path, src)
    await env.run_until(lambda: env.scanner.status.state == "ready")
    assert env.catalog.count() == 3
    assert env.catalog.get_state("skipped_non_bot") == "1"
    assert src.read_order == [5, 4, 3, 2, 1]
    assert env.catalog.get_state("backfill_done") == "1"
    assert env.catalog.get_state("chat_id") == "100"
    assert env.catalog.get_state("chat_title") == "CCTV Rumah"
    assert env.scanner.topics == {2: "Musholla Depan"}
    assert env.scanner.chat_id == 100


async def test_backfill_resumes_from_cursor(tmp_path):
    src = FakeSource([msg(i) for i in range(1, 6)])
    env = Env(tmp_path, src)
    env.catalog.set_state("chat_id", "100")
    env.catalog.set_state("backfill_cursor", "3")
    await env.run_until(lambda: env.scanner.status.state == "ready")
    backfill = [c for c in src.history_calls if c["newest_first"]]
    assert backfill == [{"offset_id": 3, "min_id": 0, "newest_first": True}]
    assert env.catalog.get(1) is not None and env.catalog.get(2) is not None


async def test_catch_up_after_restart(tmp_path):
    src = FakeSource([msg(10), msg(11), msg(12)])
    env = Env(tmp_path, src)
    env.catalog.set_state("chat_id", "100")
    env.catalog.set_state("backfill_done", "1")
    env.catalog.add([Record(10, 2, "photo", 1010.0, "person")])
    await env.run_until(lambda: env.scanner.status.state == "ready")
    assert {"offset_id": 0, "min_id": 10, "newest_first": False} in src.history_calls
    assert env.catalog.get(11) is not None and env.catalog.get(12) is not None


async def test_new_and_deleted_events(tmp_path):
    src = FakeSource([msg(1)])
    env = Env(tmp_path, src)

    async def scenario():
        stop = asyncio.Event()
        task = asyncio.create_task(env.scanner.run(stop))
        async with asyncio.timeout(2):
            while env.scanner.status.state != "ready":
                await asyncio.sleep(0.005)
        await src.emit_new(msg(2, kind="video"))
        assert env.catalog.get(2) is not None
        await src.emit_deleted([1])
        assert env.catalog.get(1) is None
        stop.set()
        await task

    await scenario()


async def test_group_change_clears_catalog_and_cache(tmp_path):
    src = FakeSource([msg(50)], chat_id=2)
    env = Env(tmp_path, src)
    env.catalog.set_state("chat_id", "1")
    env.catalog.set_state("backfill_done", "1")
    env.catalog.add([Record(999, 2, "photo", 1.0, None)])
    (tmp_path / "cache").mkdir()
    (tmp_path / "cache" / "999-full").write_bytes(b"lama")
    await env.run_until(lambda: env.scanner.status.state == "ready")
    assert env.catalog.get(999) is None
    assert env.catalog.get(50) is not None
    assert env.catalog.get_state("chat_id") == "2"
    assert not (tmp_path / "cache" / "999-full").exists()


async def test_connect_error_sets_error_status_and_retries(tmp_path):
    src = FakeSource([msg(1)])
    src.fail_on_connect = ConnectionError("x")
    env = Env(tmp_path, src)
    seen = []
    await env.run_until(lambda: seen.append(env.scanner.status.state) or env.scanner.status.state == "ready")
    assert "error" in seen
    assert src.connects == 2


async def test_auth_revoked_means_disconnected(tmp_path):
    class SessionRevokedError(Exception):
        pass

    src = FakeSource([msg(1)])
    src.fail_on_connect = SessionRevokedError()
    env = Env(tmp_path, src)
    await env.run_until(lambda: env.scanner.status.state == "disconnected" and src.connects >= 1)
    assert env.scanner.status.message == "Sesi Telegram tidak berlaku lagi. Jalankan login ulang."


async def test_logout_detected_disconnects(tmp_path):
    src = FakeSource([msg(1)])
    env = Env(tmp_path, src)
    env.scanner.source_factory = lambda: src if src.configured else None

    async def scenario():
        stop = asyncio.Event()
        task = asyncio.create_task(env.scanner.run(stop))
        async with asyncio.timeout(2):
            while env.scanner.status.state != "ready":
                await asyncio.sleep(0.005)
            src.configured = False
            while env.scanner.status.state != "disconnected":
                await asyncio.sleep(0.005)
        assert src.disconnects >= 1
        assert env.scanner.source is None
        stop.set()
        await task

    await scenario()


async def test_label_parsed_from_caption(tmp_path):
    src = FakeSource([msg(1, kind="video", caption="🎥 Rekaman Video: Event car di rumah_gerbang")])
    env = Env(tmp_path, src)
    await env.run_until(lambda: env.scanner.status.state == "ready")
    assert env.catalog.get(1).label == "car"


async def test_hung_connect_times_out_and_retries(tmp_path):
    src = FakeSource([msg(1)])
    src.hang_on_connect = True
    env = Env(tmp_path, src)
    env.scanner.connect_timeout_s = 0.05
    await env.run_until(lambda: env.scanner.status.state == "ready")
    assert src.connects == 2
    assert env.catalog.count() == 1
