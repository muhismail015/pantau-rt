import asyncio
import json
import logging

import httpx
import respx

from pantau.cameras import Camera, CameraStore
from pantau.mediamtx import PATH_DEFAULTS, MediaMTXClient, SyncResult, desired_paths, sync_forever

BASE = "http://mediamtx:9997"
CAMS = [
    Camera(id="a", name="A", main_url="rtsp://u:SECRETPW@h/main", sub_url="rtsp://u:SECRETPW@h/sub"),
    Camera(id="b", name="B", main_url="rtsp://h/b"),
]


def test_desired_paths():
    paths = desired_paths(CAMS)
    assert {n: c["source"] for n, c in paths.items()} == {
        "a/main": "rtsp://u:SECRETPW@h/main",
        "a/sub": "rtsp://u:SECRETPW@h/sub",
        "b/main": "rtsp://h/b",
        "b/sub": "rtsp://h/b",
    }
    assert all(c["sourceOnDemand"] is True and c["rtspTransport"] == "tcp" for c in paths.values())


def test_transcoded_sub_runs_ffmpeg_from_internal_main():
    cam = Camera(id="m", name="M", main_url="rtsp://u:SECRETPW@h/main", sub_url="rtsp://u:SECRETPW@h/sub", transcode_sub=True)
    paths = desired_paths([cam], internal_secret="int-key")
    sub = paths["m/sub"]
    assert sub["source"] == "publisher" and "sourceOnDemand" not in sub
    cmd = sub["runOnDemand"]
    assert "rtsp://pantau-internal:int-key@localhost:$RTSP_PORT/m/main" in cmd
    assert cmd.rstrip().endswith("rtsp://pantau-internal:int-key@localhost:$RTSP_PORT/$MTX_PATH")
    assert "scale=640:360" in cmd and "fps=15" in cmd and "libx264" in cmd and "-an" in cmd
    assert "SECRETPW" not in cmd  # kamera tidak dibaca langsung
    assert sub["runOnDemandRestart"] is True
    assert paths["m/main"]["source"] == "rtsp://u:SECRETPW@h/main"


def test_transcode_without_secret_falls_back_to_camera_sub(caplog):
    cam = Camera(id="m", name="M", main_url="rtsp://h/main", sub_url="rtsp://h/sub", transcode_sub=True)
    paths = desired_paths([cam], internal_secret=None)
    assert paths["m/sub"]["source"] == "rtsp://h/sub"
    assert "PANTAU_INTERNAL_SECRET" in caplog.text


@respx.mock
async def test_sync_replaces_and_deletes_stale():
    respx.get(f"{BASE}/v3/config/paths/list").respond(
        json={"items": [{"name": "a/main"}, {"name": "old/sub"}, {"name": "all_others"}]}
    )
    rep = respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    dele = respx.delete(f"{BASE}/v3/config/paths/delete/old/sub").respond(200)
    res = await MediaMTXClient(BASE).sync(CAMS)
    assert res == SyncResult(upserted=4, deleted=1)
    assert dele.called and rep.call_count == 4
    body = json.loads(rep.calls[0].request.content)
    assert body["sourceOnDemand"] is True and body["rtspTransport"] == "tcp"
    assert body["source"].startswith("rtsp://")


def _as_mediamtx_reports(paths):
    """MediaMTX 1.22 menyembunyikan kredensial di respons API."""
    out = []
    for n, conf in paths.items():
        c = {"name": n, **conf}
        if c["source"].startswith("rtsp://") and "@" in c["source"]:
            c["source"] = "rtsp://<redacted>:<redacted>@" + c["source"].rsplit("@", 1)[1]
        out.append(c)
    return out


@respx.mock
async def test_sync_skips_unchanged_paths_despite_redaction():
    client = MediaMTXClient(BASE)
    lst = respx.get(f"{BASE}/v3/config/paths/list")
    rep = respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    lst.respond(json={"items": []})
    assert (await client.sync(CAMS)).upserted == 4          # start: semua dipasang
    lst.respond(json={"items": _as_mediamtx_reports(desired_paths(CAMS))})
    assert await client.sync(CAMS) == SyncResult(upserted=0, deleted=0)
    assert rep.call_count == 4


@respx.mock
async def test_credential_change_triggers_replace():
    client = MediaMTXClient(BASE)
    lst = respx.get(f"{BASE}/v3/config/paths/list").respond(json={"items": []})
    rep = respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    await client.sync(CAMS)
    lst.respond(json={"items": _as_mediamtx_reports(desired_paths(CAMS))})
    changed = [CAMS[0].model_copy(update={"main_url": "rtsp://u:NEWPW@h/main"}), CAMS[1]]
    assert (await client.sync(changed)).upserted == 1
    assert rep.calls[-1].request.url.path.endswith("/replace/a/main")


@respx.mock
async def test_changed_host_triggers_replace_even_after_restart_of_api():
    lst = respx.get(f"{BASE}/v3/config/paths/list")
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    reported = _as_mediamtx_reports(desired_paths(CAMS))
    reported[0]["source"] = "rtsp://<redacted>:<redacted>@lain/main"
    lst.respond(json={"items": reported})
    client = MediaMTXClient(BASE)
    await client.sync(CAMS)                                   # api baru start: pasang semua sekali
    lst.respond(json={"items": _as_mediamtx_reports(desired_paths(CAMS))})
    assert (await client.sync(CAMS)).upserted == 0


@respx.mock
async def test_replace_falls_back_to_add_on_404():
    respx.post(f"{BASE}/v3/config/paths/replace/b/sub").respond(404)
    add = respx.post(f"{BASE}/v3/config/paths/add/b/sub").respond(200)
    await MediaMTXClient(BASE).replace_path("b/sub", {"source": "rtsp://h/b", **PATH_DEFAULTS})
    assert add.called


@respx.mock
async def test_delete_ignores_404():
    respx.delete(f"{BASE}/v3/config/paths/delete/x/sub").respond(404)
    await MediaMTXClient(BASE).delete_path("x/sub")


@respx.mock
async def test_sync_sends_transcode_conf_with_client_secret():
    cam = Camera(id="m", name="M", main_url="rtsp://h/main", transcode_sub=True)
    respx.get(f"{BASE}/v3/config/paths/list").respond(json={"items": []})
    rep = respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    await MediaMTXClient(BASE, internal_secret="int-key").sync([cam])
    bodies = {c.request.url.path.rsplit("/replace/", 1)[1]: json.loads(c.request.content) for c in rep.calls}
    assert bodies["m/sub"]["source"] == "publisher" and "int-key" in bodies["m/sub"]["runOnDemand"]


@respx.mock
async def test_restart_recovery_readds_everything():
    respx.get(f"{BASE}/v3/config/paths/list").respond(json={"items": []})
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(404)
    add = respx.post(url__regex=rf"{BASE}/v3/config/paths/add/.*").respond(200)
    await MediaMTXClient(BASE).sync(CAMS)
    assert add.call_count == 4


@respx.mock
async def test_sync_forever_survives_errors_and_hides_password(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    store = CameraStore(tmp_path / "c.json")
    store.replace_all(CAMS)
    lst = respx.get(f"{BASE}/v3/config/paths/list").mock(side_effect=[
        httpx.ConnectError("rtsp://u:SECRETPW@h/main down"),
        httpx.Response(200, json={"items": []}),
    ])
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(500, text="bad source rtsp://u:SECRETPW@h/sub")
    stop = asyncio.Event()
    task = asyncio.create_task(sync_forever(MediaMTXClient(BASE), store, interval_s=3600, stop=stop))
    await asyncio.sleep(2.5)  # gagal sekali, coba lagi setelah 2 detik
    stop.set()
    await asyncio.wait_for(task, 5)
    assert lst.call_count >= 2
    assert "SECRETPW" not in caplog.text
    assert caplog.text  # kegagalan memang di-log


@respx.mock
async def test_sync_forever_wakes_early(tmp_path):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all(CAMS)
    lst = respx.get(f"{BASE}/v3/config/paths/list").respond(200, json={"items": []})
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    stop, wake = asyncio.Event(), asyncio.Event()
    task = asyncio.create_task(sync_forever(MediaMTXClient(BASE), store, interval_s=3600, stop=stop, wake=wake))
    await asyncio.sleep(0.2)
    assert lst.call_count == 1
    wake.set()
    await asyncio.sleep(0.2)
    assert lst.call_count == 2 and not wake.is_set()
    stop.set()
    await asyncio.wait_for(task, 5)


@respx.mock
async def test_kick_viewers_only_on_given_cameras():
    respx.get(f"{BASE}/v3/webrtcsessions/list").respond(
        json={"items": [{"id": "w1", "path": "a/main"}, {"id": "w2", "path": "b/sub"}]}
    )
    respx.get(f"{BASE}/v3/hlssessions/list").respond(json={"items": [{"id": "h1", "path": "a/sub"}, {"id": "h2", "path": "a/sub"}]})
    k1 = respx.post(f"{BASE}/v3/webrtcsessions/kick/w1").respond(200)
    k2 = respx.post(f"{BASE}/v3/webrtcsessions/kick/w2").respond(200)
    k3 = respx.post(f"{BASE}/v3/hlssessions/kick/h1").respond(200)
    respx.post(f"{BASE}/v3/hlssessions/kick/h2").respond(404)  # sudah tutup sendiri
    assert await MediaMTXClient(BASE).kick_viewers({"a"}) == 2
    assert k1.called and k3.called and not k2.called


async def test_revoker_kicks_from_worker_threads():
    from pantau.mediamtx import SessionRevoker

    kicked: list[set[str]] = []

    class Client:
        async def kick_viewers(self, ids):
            kicked.append(set(ids))
            return 0

    revoker, stop = SessionRevoker(), asyncio.Event()
    task = asyncio.create_task(revoker.run(Client(), stop))
    await asyncio.sleep(0)
    await asyncio.to_thread(revoker.revoke, {"a"})  # rute sync berjalan di thread pool
    for _ in range(100):
        if kicked:
            break
        await asyncio.sleep(0.01)
    stop.set()
    await task
    assert kicked == [{"a"}]


def test_revoker_without_loop_is_harmless():
    from pantau.mediamtx import SessionRevoker

    SessionRevoker().revoke({"a"})  # MediaMTX tidak dipasang: tidak ada yang diputus, tidak error
