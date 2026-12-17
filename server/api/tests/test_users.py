from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from pantau.firebase import FirebaseServices
from pantau.main import Settings, create_app
from pantau.users import create_admin
from tests.fakes import ADIK, AYAH, IBU, TOKENS, FakeAccounts, FakeDirectory, FakeVerifier
from tests.test_app import ENV

ADMIN = {"Authorization": "Bearer t-ibu"}


@pytest.fixture
def env(tmp_path):
    verifier = FakeVerifier(TOKENS)
    directory = FakeDirectory([AYAH, IBU, ADIK])
    accounts = FakeAccounts()
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False,
                     firebase=FirebaseServices(verifier, directory, accounts))
    with TestClient(app) as c:
        yield c, verifier, directory, accounts


def test_access_rules(env, tmp_path):
    c, *_ = env
    assert c.get("/api/admin/users").status_code == 401
    r = c.get("/api/admin/users", headers={"Authorization": "Bearer t-ayah"})
    assert r.status_code == 403 and r.json()["detail"] == "Halaman ini khusus admin"
    with TestClient(create_app(Settings(data_dir=tmp_path / "x"), env=ENV, start_background=False)) as bare:
        r = bare.get("/api/admin/users", headers=ADMIN)
        assert r.status_code == 503 and r.json()["detail"] == "Login belum dipasang di server"


def test_list_users(env):
    c, *_ = env
    data = c.get("/api/admin/users", headers=ADMIN).json()
    assert [u["username"] for u in data] == ["adik", "ayah", "ibu"]
    assert data[1] == {"uid": "u-ayah", "username": "ayah", "role": "user", "allowedCameraIds": ["rumah-depan"], "disabled": False}


def test_create_user_and_login_works(env):
    c, verifier, directory, accounts = env
    r = c.post("/api/admin/users", headers=ADMIN, json={
        "username": "kakak", "password": "rahasia123", "role": "user", "allowedCameraIds": ["rumah-depan"],
    })
    assert r.status_code == 201
    uid = r.json()["uid"]
    assert accounts.emails["kakak@pantau.local"] == uid
    assert directory.get(uid).allowed_camera_ids == ("rumah-depan",)
    verifier.tokens["t-kakak"] = uid
    cams = c.get("/api/cameras", headers={"Authorization": "Bearer t-kakak"}).json()
    assert [x["id"] for x in cams] == ["musholla-depan", "rumah-depan"]


@pytest.mark.parametrize("body,status,detail", [
    ({"username": "ayah", "password": "rahasia123", "role": "user"}, 409, "Username sudah dipakai"),
    ({"username": "Ka", "password": "rahasia123", "role": "user"}, 422, None),
    ({"username": "kakak", "password": "pendek", "role": "user"}, 422, "Password minimal 8 karakter"),
    ({"username": "kakak", "password": "rahasia123", "role": "raja"}, 422, None),
    ({"username": "kakak", "password": "rahasia123", "role": "user", "allowedCameraIds": ["tidak-ada"]}, 422, "Kamera tidak dikenal: tidak-ada"),
])
def test_create_rejects(env, body, status, detail):
    c, *_ = env
    r = c.post("/api/admin/users", headers=ADMIN, json=body)
    assert r.status_code == status
    if detail:
        assert r.json()["detail"] == detail


def test_cannot_disable_or_delete_self_409(env):
    c, *_ = env
    msg = "Admin tidak bisa menonaktifkan atau menghapus akunnya sendiri"
    r = c.patch("/api/admin/users/u-ibu", headers=ADMIN, json={"disabled": True})
    assert r.status_code == 409 and r.json()["detail"] == msg
    r = c.delete("/api/admin/users/u-ibu", headers=ADMIN)
    assert r.status_code == 409 and r.json()["detail"] == msg


def test_last_admin_cannot_be_demoted_409(env):
    c, _, directory, _ = env
    r = c.patch("/api/admin/users/u-ibu", headers=ADMIN, json={"role": "user"})
    assert r.status_code == 409 and r.json()["detail"] == "Harus ada minimal satu admin aktif"
    # dengan admin aktif kedua, menurunkan diri sendiri boleh
    directory.put(replace(AYAH, role="admin"))
    c.app.state.identity.invalidate("u-ayah")
    assert c.patch("/api/admin/users/u-ibu", headers=ADMIN, json={"role": "user"}).status_code == 200


def test_disabled_admin_does_not_count(env):
    c, _, directory, _ = env
    directory.put(replace(AYAH, role="admin", disabled=True))
    assert c.patch("/api/admin/users/u-ibu", headers=ADMIN, json={"role": "user"}).status_code == 409


def test_disable_takes_effect_immediately(env):
    c, _, directory, accounts = env
    h = {"Authorization": "Bearer t-ayah"}
    assert c.get("/api/cameras", headers=h).status_code == 200
    r = c.patch("/api/admin/users/u-ayah", headers=ADMIN, json={"disabled": True})
    assert r.status_code == 200 and r.json()["disabled"] is True
    assert accounts.disabled["u-ayah"] is True
    assert c.get("/api/cameras", headers=h).status_code == 403
    c.patch("/api/admin/users/u-ayah", headers=ADMIN, json={"disabled": False})
    assert c.get("/api/cameras", headers=h).status_code == 200


def test_update_password_and_cameras(env):
    c, _, directory, accounts = env
    r = c.patch("/api/admin/users/u-ayah", headers=ADMIN, json={"password": "barubaru1", "allowedCameraIds": []})
    assert r.status_code == 200
    assert accounts.passwords["u-ayah"] == "barubaru1"
    assert directory.get("u-ayah").allowed_camera_ids == ()
    assert c.patch("/api/admin/users/u-ayah", headers=ADMIN, json={"password": "x"}).status_code == 422
    assert c.patch("/api/admin/users/tidak-ada", headers=ADMIN, json={"disabled": True}).status_code == 404


def test_delete_user(env):
    c, _, directory, _ = env
    assert c.delete("/api/admin/users/u-adik", headers=ADMIN).status_code == 204
    assert directory.get("u-adik") is None
    assert c.get("/api/cameras", headers={"Authorization": "Bearer t-adik"}).status_code == 403


def test_cli_create_admin():
    directory, accounts = FakeDirectory(), FakeAccounts()
    uid = create_admin("pemilik", "rahasia123", directory, accounts)
    assert directory.get(uid).role == "admin" and accounts.emails["pemilik@pantau.local"] == uid
    # dijalankan lagi: reset password, aktif kembali, tetap admin
    directory.put(replace(directory.get(uid), disabled=True, role="user"))
    assert create_admin("pemilik", "lainlain9", directory, accounts) == uid
    assert accounts.passwords[uid] == "lainlain9" and accounts.disabled[uid] is False
    assert directory.get(uid).role == "admin" and not directory.get(uid).disabled
    with pytest.raises(ValueError):
        create_admin("pemilik", "pendek", directory, accounts)


@pytest.fixture
def revoking(tmp_path):
    from tests.fakes import FakeRevoker

    revoker = FakeRevoker()
    app = create_app(Settings(data_dir=tmp_path), env=ENV, start_background=False, revoker=revoker,
                     firebase=FirebaseServices(FakeVerifier(TOKENS), FakeDirectory([AYAH, IBU, ADIK]), FakeAccounts()))
    with TestClient(app) as c:
        yield c, revoker


@pytest.mark.parametrize("change", [{"disabled": True}, {"allowedCameraIds": []}])
def test_reducing_access_cuts_running_streams(revoking, change):
    # MediaMTX hanya bertanya ke hook saat sesi dibuka; sesi yang sedang jalan harus diputus.
    c, revoker = revoking
    assert c.patch("/api/admin/users/u-ayah", headers=ADMIN, json=change).status_code == 200
    assert revoker.revoked == [{"rumah-depan"}]


def test_deleting_user_cuts_running_streams(revoking):
    c, revoker = revoking
    assert c.delete("/api/admin/users/u-ayah", headers=ADMIN).status_code == 204
    assert revoker.revoked == [{"rumah-depan"}]


def test_granting_access_cuts_nothing(revoking):
    c, revoker = revoking
    r = c.patch("/api/admin/users/u-adik", headers=ADMIN, json={"allowedCameraIds": ["rumah-depan"]})
    assert r.status_code == 200
    assert revoker.revoked == []
