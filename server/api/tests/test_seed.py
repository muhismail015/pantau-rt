import pytest

from pantau.cameras import CameraPatch, CameraStore, CameraStoreError
from pantau.seed import cameras_from_env, ensure_seeded

ENV = {
    "CAM1_ID": "musholla-depan", "CAM1_NAME": "Musholla depan", "CAM1_MAIN": "rtsp://u:p@192.168.100.77:554/a",
    "CAM1_PUBLIC": "true",
    "CAM2_ID": "rumah-depan", "CAM2_NAME": "Rumah depan", "CAM2_MAIN": "rtsp://u:p@192.168.100.19:554/onvif1",
    "CAM2_LOCKED": "true",
    "CAM4_ID": "lompat", "CAM4_NAME": "x", "CAM4_MAIN": "rtsp://h/x",
}


def test_reads_consecutive_cameras_only():
    cams = cameras_from_env(ENV)
    assert [c.id for c in cams] == ["musholla-depan", "rumah-depan"]
    assert cams[0].is_public and not cams[0].locked_private and cams[0].order == 1
    assert cams[1].locked_private and not cams[1].is_public and cams[1].order == 2


def test_optional_sub():
    cams = cameras_from_env({**ENV, "CAM1_SUB": "rtsp://u:p@h/sub"})
    assert cams[0].sub_url == "rtsp://u:p@h/sub" and cams[1].sub_url is None


def test_bad_bool_is_error():
    with pytest.raises(ValueError, match="CAM1_PUBLIC"):
        cameras_from_env({**ENV, "CAM1_PUBLIC": "ya"})


def test_public_and_locked_is_error_naming_variable():
    with pytest.raises(ValueError, match="CAM1"):
        cameras_from_env({**ENV, "CAM1_LOCKED": "true"})


def test_missing_main_is_error():
    env = dict(ENV)
    del env["CAM1_MAIN"]
    with pytest.raises(ValueError, match="CAM1_MAIN"):
        cameras_from_env(env)


def test_error_message_has_no_password():
    with pytest.raises(ValueError) as e:
        cameras_from_env({"CAM1_ID": "Bad Id", "CAM1_NAME": "x", "CAM1_MAIN": "rtsp://u:SECRETPW@h/x"})
    assert "SECRETPW" not in str(e.value)


def test_seed_only_when_file_missing(tmp_path):
    store = CameraStore(tmp_path / "cameras.json")
    assert ensure_seeded(store, ENV) is True
    store.update("musholla-depan", CameraPatch(is_public=False))
    store2 = CameraStore(tmp_path / "cameras.json")
    assert ensure_seeded(store2, ENV) is False
    assert store2.get("musholla-depan").is_public is False


def test_corrupt_file_does_not_reseed(tmp_path):
    p = tmp_path / "cameras.json"
    p.write_text("{rusak")
    with pytest.raises(CameraStoreError):
        ensure_seeded(CameraStore(p), ENV)
    assert p.read_text() == "{rusak"


def test_no_cameras_in_env_refuses_and_writes_nothing(tmp_path):
    p = tmp_path / "cameras.json"
    with pytest.raises(ValueError, match="CAM1_ID"):
        ensure_seeded(CameraStore(p), {"OTHER": "x"})
    assert not p.exists()


def test_transcode_flag():
    cams = cameras_from_env({**ENV, "CAM1_TRANSCODE": "true"})
    assert cams[0].transcode_sub is True and cams[1].transcode_sub is False
