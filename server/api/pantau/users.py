"""Kelola akun keluarga: API admin dan perintah pembuat admin pertama."""

from __future__ import annotations

import argparse
import getpass
import logging
import os
import re
import sys
from dataclasses import replace
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Response

from pantau.cameras import CameraStore
from pantau.guards import admin_dependency
from pantau.identity import AccountAdmin, AccountExists, Identity, Revoker, UserDirectory, UserProfile, Viewer

log = logging.getLogger("pantau")

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
MIN_PASSWORD = 8
EMAIL_DOMAIN = "pantau.local"

USERNAME_MESSAGE = "Username hanya boleh huruf kecil, angka, titik, garis bawah, atau strip, 3 sampai 32 karakter"
PASSWORD_MESSAGE = "Password minimal 8 karakter"
SELF_MESSAGE = "Admin tidak bisa menonaktifkan atau menghapus akunnya sendiri"
LAST_ADMIN_MESSAGE = "Harus ada minimal satu admin aktif"


def email_for(username: str) -> str:
    return f"{username}@{EMAIL_DOMAIN}"


def _check_username(username: Any) -> str:
    if not isinstance(username, str) or not USERNAME_RE.fullmatch(username):
        raise ValueError(USERNAME_MESSAGE)
    return username


def _check_password(password: Any) -> str:
    if not isinstance(password, str) or len(password) < MIN_PASSWORD:
        raise ValueError(PASSWORD_MESSAGE)
    return password


def _user_json(p: UserProfile) -> dict[str, Any]:
    return {
        "uid": p.uid,
        "username": p.username,
        "role": p.role,
        "allowedCameraIds": list(p.allowed_camera_ids),
        "disabled": p.disabled,
    }


def _active_admins(directory: UserDirectory) -> list[UserProfile]:
    return [p for p in directory.list() if p.role == "admin" and not p.disabled]


def users_router(
    identity: Identity,
    directory: UserDirectory | None,
    accounts: AccountAdmin | None,
    store: CameraStore,
    revoker: Revoker | None = None,
) -> APIRouter:
    require_admin = admin_dependency(identity)

    def private_access(profile: UserProfile) -> set[str]:
        """Kamera non-publik yang boleh ditonton profil ini (kamera publik tidak perlu diputus)."""
        if profile.disabled:
            return set()
        private = {c.id for c in store.all() if not c.visible_to_public()}
        return private if profile.role == "admin" else private & set(profile.allowed_camera_ids)

    def cut_streams(before: UserProfile, after: UserProfile | None) -> None:
        lost = private_access(before) - (private_access(after) if after else set())
        if lost and revoker is not None:
            revoker.revoke(lost)
    router = APIRouter(prefix="/api/admin/users", dependencies=[Depends(require_admin)])

    def dirs() -> tuple[UserDirectory, AccountAdmin]:
        assert directory is not None and accounts is not None  # admin_dependency sudah menolak tanpa Firebase
        return directory, accounts

    def unprocessable(message: str) -> HTTPException:
        return HTTPException(422, message)

    def check_role(role: Any) -> str:
        if role not in ("admin", "user"):
            raise unprocessable("Peran harus admin atau user")
        return role

    def check_cameras(ids: Any) -> tuple[str, ...]:
        if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
            raise unprocessable("Daftar kamera tidak valid")
        for i in ids:
            if store.get(i) is None:
                raise unprocessable(f"Kamera tidak dikenal: {i}")
        return tuple(dict.fromkeys(ids))

    @router.get("")
    def list_users() -> list[dict[str, Any]]:
        d, _ = dirs()
        return [_user_json(p) for p in sorted(d.list(), key=lambda p: p.username)]

    @router.post("", status_code=201)
    def create_user(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        d, a = dirs()
        try:
            username = _check_username(payload.get("username"))
            password = _check_password(payload.get("password"))
        except ValueError as e:
            raise unprocessable(str(e)) from None
        role = check_role(payload.get("role"))
        cams = check_cameras(payload.get("allowedCameraIds", []))
        if any(p.username == username for p in d.list()):
            raise HTTPException(409, "Username sudah dipakai")
        try:
            uid = a.create(email_for(username), password)
        except AccountExists:
            raise HTTPException(409, "Username sudah dipakai") from None
        profile = UserProfile(uid=uid, username=username, role=role, allowed_camera_ids=cams, disabled=False)  # type: ignore[arg-type]
        try:
            d.put(profile)
        except Exception:
            a.delete(uid)  # jangan tinggalkan akun login tanpa profil
            raise
        log.info("user %s dibuat (%s)", username, role)
        return _user_json(profile)

    @router.patch("/{uid}")
    def update_user(uid: str, payload: dict[str, Any] = Body(...), me: Viewer = Depends(require_admin)) -> dict[str, Any]:
        d, a = dirs()
        current = d.get(uid)
        if current is None:
            raise HTTPException(404, "User tidak ditemukan")
        updated = current
        if "role" in payload:
            updated = replace(updated, role=check_role(payload["role"]))  # type: ignore[arg-type]
        if "allowedCameraIds" in payload:
            updated = replace(updated, allowed_camera_ids=check_cameras(payload["allowedCameraIds"]))
        if "disabled" in payload:
            if not isinstance(payload["disabled"], bool):
                raise unprocessable("Status aktif tidak valid")
            updated = replace(updated, disabled=payload["disabled"])
        password = payload.get("password")
        if password not in (None, ""):
            try:
                _check_password(password)
            except ValueError as e:
                raise unprocessable(str(e)) from None

        if uid == me.uid and updated.disabled:
            raise HTTPException(409, SELF_MESSAGE)
        was_active_admin = current.role == "admin" and not current.disabled
        stays_active_admin = updated.role == "admin" and not updated.disabled
        if was_active_admin and not stays_active_admin and len(_active_admins(d)) <= 1:
            raise HTTPException(409, LAST_ADMIN_MESSAGE)

        if password not in (None, ""):
            a.set_password(uid, password)
        if updated.disabled != current.disabled:
            a.set_disabled(uid, updated.disabled)
        d.put(updated)
        identity.invalidate(uid)
        cut_streams(current, updated)
        return _user_json(updated)

    @router.delete("/{uid}", status_code=204)
    def delete_user(uid: str, me: Viewer = Depends(require_admin)) -> Response:
        d, a = dirs()
        current = d.get(uid)
        if current is None:
            raise HTTPException(404, "User tidak ditemukan")
        if uid == me.uid:
            raise HTTPException(409, SELF_MESSAGE)
        if current.role == "admin" and not current.disabled and len(_active_admins(d)) <= 1:
            raise HTTPException(409, LAST_ADMIN_MESSAGE)
        a.delete(uid)
        d.delete(uid)
        identity.invalidate(uid)
        cut_streams(current, None)
        log.info("user %s dihapus", current.username)
        return Response(status_code=204)

    return router


def create_admin(username: str, password: str, directory: UserDirectory, accounts: AccountAdmin) -> str:
    """Buat admin, atau kalau username sudah ada: ganti password dan jadikan admin aktif."""
    _check_username(username)
    _check_password(password)
    email = email_for(username)
    uid = accounts.find_uid(email)
    if uid is None:
        uid = accounts.create(email, password)
    else:
        accounts.set_password(uid, password)
        accounts.set_disabled(uid, False)
    existing = directory.get(uid)
    cams = existing.allowed_camera_ids if existing else ()
    directory.put(UserProfile(uid=uid, username=username, role="admin", allowed_camera_ids=cams, disabled=False))
    return uid


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m pantau.users")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("create-admin", help="buat admin atau reset password admin")
    p.add_argument("username")
    args = parser.parse_args(argv)

    from pantau.firebase import load_firebase

    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    fb = load_firebase(os.environ)
    if fb is None:
        print("Firebase belum terpasang. Isi kredensial service account dulu (lihat docs/firebase-setup.md).", file=sys.stderr)
        return 1
    try:
        _check_username(args.username)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1
    password = getpass.getpass("Password baru: ")
    if password != getpass.getpass("Ulangi password: "):
        print("Password tidak sama.", file=sys.stderr)
        return 1
    try:
        create_admin(args.username, password, fb.directory, fb.accounts)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1
    print(f"Admin {args.username} siap. Masuk di halaman awal Pantau dengan username ini.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
