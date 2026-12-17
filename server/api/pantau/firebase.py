"""Sambungan ke Firebase Auth dan Firestore. Hanya dipakai saat kredensial tersedia."""

from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pantau.identity import AccountAdmin, AccountExists, InvalidToken, TokenVerifier, UserDirectory, UserProfile

log = logging.getLogger("pantau")

USERS = "users"


@dataclass
class FirebaseServices:
    verifier: TokenVerifier
    directory: UserDirectory
    accounts: AccountAdmin


def _profile_from_doc(uid: str, data: dict[str, Any]) -> UserProfile:
    role = data.get("role")
    return UserProfile(
        uid=uid,
        username=str(data.get("username") or ""),
        role="admin" if role == "admin" else "user",
        allowed_camera_ids=tuple(str(i) for i in data.get("allowedCameraIds") or []),
        disabled=bool(data.get("disabled", False)),
    )


CLOCK_SKEW_S = 10


class FirebaseVerifier:
    def __init__(self, app: Any) -> None:
        self._app = app

    def verify(self, token: str) -> str:
        from firebase_admin import auth

        try:
            # check_revoked=False: pencabutan diurus lewat flag disabled di profil (cache 30 detik).
            # Jam mesin rumah atau VM Docker sering beda beberapa detik dari jam Google; tanpa toleransi
            # token yang baru terbit ditolak sebagai "used too early".
            claims = auth.verify_id_token(
                token, app=self._app, check_revoked=False, clock_skew_seconds=CLOCK_SKEW_S
            )
        except Exception as e:  # noqa: BLE001
            raise InvalidToken(f"{type(e).__name__}: {str(e)[:200]}") from e
        return str(claims["uid"])


class FirestoreDirectory:
    def __init__(self, app: Any) -> None:
        from firebase_admin import firestore

        self._db = firestore.client(app)

    def _col(self) -> Any:
        return self._db.collection(USERS)

    def get(self, uid: str) -> UserProfile | None:
        snap = self._col().document(uid).get()
        return _profile_from_doc(uid, snap.to_dict() or {}) if snap.exists else None

    def list(self) -> list[UserProfile]:
        return [_profile_from_doc(s.id, s.to_dict() or {}) for s in self._col().stream()]

    def put(self, profile: UserProfile) -> None:
        from firebase_admin import firestore

        ref = self._col().document(profile.uid)
        data: dict[str, Any] = {
            "username": profile.username,
            "role": profile.role,
            "allowedCameraIds": list(profile.allowed_camera_ids),
            "disabled": profile.disabled,
        }
        if not ref.get().exists:
            data["createdAt"] = firestore.SERVER_TIMESTAMP
        ref.set(data, merge=True)

    def delete(self, uid: str) -> None:
        self._col().document(uid).delete()

    def remove_camera(self, camera_id: str) -> None:
        from firebase_admin import firestore

        for snap in self._col().where("allowedCameraIds", "array_contains", camera_id).stream():
            snap.reference.update({"allowedCameraIds": firestore.ArrayRemove([camera_id])})


class FirebaseAccounts:
    def __init__(self, app: Any) -> None:
        self._app = app

    def create(self, email: str, password: str) -> str:
        from firebase_admin import auth

        try:
            return auth.create_user(email=email, password=password, app=self._app).uid
        except auth.EmailAlreadyExistsError as e:
            raise AccountExists(email) from e

    def find_uid(self, email: str) -> str | None:
        from firebase_admin import auth

        try:
            return auth.get_user_by_email(email, app=self._app).uid
        except auth.UserNotFoundError:
            return None

    def set_password(self, uid: str, password: str) -> None:
        from firebase_admin import auth

        auth.update_user(uid, password=password, app=self._app)

    def set_disabled(self, uid: str, disabled: bool) -> None:
        from firebase_admin import auth

        auth.update_user(uid, disabled=disabled, app=self._app)

    def delete(self, uid: str) -> None:
        from firebase_admin import auth

        try:
            auth.delete_user(uid, app=self._app)
        except auth.UserNotFoundError:
            pass


def _credential_source(env: Mapping[str, str]) -> dict[str, Any] | str | None:
    raw = (env.get("FIREBASE_SERVICE_ACCOUNT_JSON") or "").strip()
    if raw:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            # Isi variabel ini rahasia: jangan pernah ikut dicetak.
            log.error("FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON yang valid; login dimatikan")
            return None
        return data if isinstance(data, dict) else None
    path = (env.get("GOOGLE_APPLICATION_CREDENTIALS") or "").strip()
    if path and Path(path).is_file():
        return path
    return None


def load_firebase(env: Mapping[str, str]) -> FirebaseServices | None:
    source = _credential_source(env)
    if source is None:
        log.warning("Firebase tidak terpasang: login dimatikan, hanya kamera publik yang tampil")
        return None
    import firebase_admin
    from firebase_admin import credentials

    try:
        app = firebase_admin.initialize_app(credentials.Certificate(source), name="pantau")
        return FirebaseServices(FirebaseVerifier(app), FirestoreDirectory(app), FirebaseAccounts(app))
    except Exception as e:  # noqa: BLE001
        log.error("Firebase gagal dimuat (%s); login dimatikan", type(e).__name__)
        return None
