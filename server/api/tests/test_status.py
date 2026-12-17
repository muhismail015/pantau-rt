import asyncio
import logging

from pantau.cameras import Camera, CameraStore
from pantau.status import StatusTracker, rtsp_host_port, tcp_reachable


def test_host_port_parsing():
    assert rtsp_host_port("rtsp://admin:p@ss@192.168.100.77:554/x") == ("192.168.100.77", 554)
    assert rtsp_host_port("rtsp://192.168.100.19/onvif1") == ("192.168.100.19", 554)
    assert rtsp_host_port("rtsp://u:a/b@10.0.0.5:8554/cam?x=1") == ("10.0.0.5", 8554)


async def test_tcp_reachable_closed_port():
    assert await tcp_reachable("127.0.0.1", 1, timeout_s=1) is False


async def test_offline_camera_does_not_stop_others(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([
        Camera(id="a", name="A", main_url="rtsp://u:SECRETPW@10.0.0.1/x"),
        Camera(id="b", name="B", main_url="rtsp://10.0.0.2/x"),
    ])

    async def reach(host, port):
        return host == "10.0.0.1"

    grabbed = []

    def grab(url, dest):
        grabbed.append(url)
        raise RuntimeError(f"gagal {url}")

    t = StatusTracker(store, tmp_path / "snap", reach=reach, grab=grab)
    await t.check_all()
    assert t.get("a").online is True and t.get("b").online is False
    assert t.get("a").checked_at is not None
    await t.snapshot_all()
    assert len(grabbed) == 1
    assert t.get("a").snapshot_at is None
    assert "SECRETPW" not in caplog.text


async def test_successful_snapshot_sets_time(tmp_path):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([Camera(id="a", name="A", main_url="rtsp://10.0.0.1/x", sub_url="rtsp://10.0.0.1/sub")])

    async def reach(host, port):
        return True

    seen = []

    def grab(url, dest):
        seen.append(url)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(b"jpg")

    t = StatusTracker(store, tmp_path / "snap", reach=reach, grab=grab)
    await t.check_all()
    await t.snapshot_all()
    assert seen == ["rtsp://10.0.0.1/sub"]
    assert t.get("a").snapshot_at is not None
    assert t.snapshot_path("a").read_bytes() == b"jpg"


async def test_reach_exception_marks_offline(tmp_path):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([Camera(id="a", name="A", main_url="rtsp://10.0.0.1/x")])

    async def reach(host, port):
        raise OSError("boom")

    t = StatusTracker(store, tmp_path, reach=reach, grab=lambda u, d: None)
    await t.check_all()
    assert t.get("a").online is False


async def test_unchecked_is_unknown(tmp_path):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([])
    assert StatusTracker(store, tmp_path).get("x").online is None


async def test_run_stops(tmp_path):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([])
    stop = asyncio.Event()
    t = StatusTracker(store, tmp_path)
    task = asyncio.create_task(t.run(60, 300, stop))
    await asyncio.sleep(0.1)
    stop.set()
    await asyncio.wait_for(task, 2)
