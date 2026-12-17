import json
import os

import pytest
from pydantic import ValidationError

from pantau.cameras import (
    Camera,
    CameraNotFound,
    CameraPatch,
    CameraStore,
    CameraStoreError,
    mask_rtsp,
)


def test_locked_and_public_is_invalid():
    with pytest.raises(ValidationError):
        Camera(id="rumah-depan", name="Rumah depan", main_url="rtsp://h/x", is_public=True, locked_private=True)


def test_bad_id_rejected():
    for bad in ["Rumah", "rumah_depan", "-a", "a--b", "a/b", ""]:
        with pytest.raises(ValidationError):
            Camera(id=bad, name="x", main_url="rtsp://h/x")


def test_main_url_must_be_rtsp():
    with pytest.raises(ValidationError):
        Camera(id="a", name="A", main_url="http://h/x")


def test_sub_source_falls_back_to_main():
    c = Camera(id="a", name="A", main_url="rtsp://h/main")
    assert c.sub_source() == "rtsp://h/main"
    c2 = Camera(id="a", name="A", main_url="rtsp://h/main", sub_url="rtsp://h/sub")
    assert c2.sub_source() == "rtsp://h/sub"


def test_visible_to_public():
    assert Camera(id="a", name="A", main_url="rtsp://h/x", is_public=True).visible_to_public()
    assert not Camera(id="a", name="A", main_url="rtsp://h/x").visible_to_public()


def test_roundtrip_file_is_camelcase(tmp_path):
    s = CameraStore(tmp_path / "cameras.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://u:p@h/x", is_public=True)])
    raw = json.loads((tmp_path / "cameras.json").read_text())
    assert raw["version"] == 1 and raw["cameras"][0]["isPublic"] is True and "mainUrl" in raw["cameras"][0]
    s2 = CameraStore(tmp_path / "cameras.json")
    s2.load()
    assert s2.get("a").is_public is True


def test_all_sorted_by_order_then_id(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([
        Camera(id="c", name="C", main_url="rtsp://h/1", order=2),
        Camera(id="b", name="B", main_url="rtsp://h/2", order=1),
        Camera(id="a", name="A", main_url="rtsp://h/3", order=2),
    ])
    assert [c.id for c in s.all()] == ["b", "a", "c"]


def test_duplicate_ids_rejected(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    with pytest.raises(CameraStoreError):
        s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/1"), Camera(id="a", name="B", main_url="rtsp://h/2")])


def test_update_applies_only_sent_fields(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/x", is_public=True)])
    s.update("a", CameraPatch(lat=-6.2, lng=106.8))
    c = s.get("a")
    assert (c.lat, c.lng, c.is_public, c.name) == (-6.2, 106.8, True, "A")


def test_update_cannot_publicize_locked(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="r", name="R", main_url="rtsp://h/x", locked_private=True)])
    with pytest.raises(CameraStoreError):
        s.update("r", CameraPatch(is_public=True))
    assert s.get("r").is_public is False


def test_update_unknown_raises(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([])
    with pytest.raises(CameraNotFound):
        s.update("x", CameraPatch(name="y"))


def test_corrupt_file_raises_and_is_untouched(tmp_path):
    p = tmp_path / "c.json"
    p.write_text('{"version": 1, "cameras": [')
    with pytest.raises(CameraStoreError):
        CameraStore(p).load()
    assert p.read_text() == '{"version": 1, "cameras": ['


def test_invalid_camera_in_file_raises(tmp_path):
    p = tmp_path / "c.json"
    p.write_text(json.dumps({"version": 1, "cameras": [{"id": "a", "name": "A", "mainUrl": "rtsp://h/x", "isPublic": True, "lockedPrivate": True}]}))
    with pytest.raises(CameraStoreError):
        CameraStore(p).load()


def test_write_is_atomic(tmp_path, monkeypatch):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/x")])
    before = (tmp_path / "c.json").read_text()

    def boom(*a, **k):
        raise OSError("disk")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        s.replace_all([])
    assert (tmp_path / "c.json").read_text() == before
    assert s.get("a") is not None  # memori juga tidak berubah


def test_mask_rtsp_handles_special_password():
    assert mask_rtsp("rtsp://admin:p@ss:w/rd@192.168.100.77:554/cam?x=1") == "rtsp://admin:***@192.168.100.77:554/cam?x=1"
    assert mask_rtsp("rtsp://admin:contohSandi@192.168.100.77:554/cam/realmonitor?channel=0&subtype=0") == \
        "rtsp://admin:***@192.168.100.77:554/cam/realmonitor?channel=0&subtype=0"
    assert mask_rtsp("rtsp://192.168.100.77/x") == "rtsp://192.168.100.77/x"


def test_transcode_sub_defaults_false_and_roundtrips(tmp_path):
    assert Camera(id="a", name="A", main_url="rtsp://h/x").transcode_sub is False
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/x", transcode_sub=True)])
    raw = json.loads((tmp_path / "c.json").read_text())
    assert raw["cameras"][0]["transcodeSub"] is True


def test_telegram_topic_default_none_and_old_file_loads(tmp_path):
    path = tmp_path / "cameras.json"
    path.write_text(json.dumps({"version": 1, "cameras": [{"id": "a", "name": "A", "mainUrl": "rtsp://h/1"}]}))
    store = CameraStore(path)
    store.load()
    assert store.get("a").telegram_topic is None
    store.update("a", CameraPatch(telegram_topic=3))
    assert json.loads(path.read_text())["cameras"][0]["telegramTopic"] == 3
