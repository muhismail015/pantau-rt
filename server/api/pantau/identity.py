"""Siapa yang sedang membuka Pantau: publik, user, atau admin."""

from __future__ import annotations

import logging
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

log = logging.getLogger(__name__)

Role = Literal["admin", "user"]

# Token Firebase berlaku 1 jam. Profil di-cache sebentar saja supaya akun yang dinonaktifkan
# kehilangan akses dalam hitungan detik, bukan setelah tokennya kedaluwarsa.
PROFILE_TTL_S = 30.0
TOKEN_TTL_S = 60.0
_MAX_CACHE = 1000
# Pesan google-auth kadang memuat potongan token (base64url panjang); jangan sampai ikut ke log.
_TOKEN_LIKE = re.compile(r"eyJ[A-Za-z0-9_\-]*|[A-Za-z0-9_\-]{32,}")


def _redact(message: str) -> str:
    return _TOKEN_LIKE.sub("[disamarkan]", message)


@dataclass(frozen=True)
class UserProfile:
    uid: str
    username: str
    role: Role
    allowed_camera_ids: tuple[str, ...]
    disabled: bool


@dataclass(frozen=True)
class Viewer:
    uid: str
    username: str
    role: Role
    allowed_camera_ids: frozenset[str]

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


class InvalidToken(Exception):
    pass


class AccountExists(Exception):
    pass


class TokenVerifier(Protocol):
    def verify(self, token: str) -> str: ...


class UserDirectory(Protocol):
    def get(self, uid: str) -> UserProfile | None: ...
    def list(self) -> list[UserProfile]: ...
    def put(self, profile: UserProfile) -> None: ...
    def delete(self, uid: str) -> None: ...
    def remove_camera(self, camera_id: str) -> None: ...


class Revoker(Protocol):
    """Memutus sesi penonton yang sedang jalan di kamera yang aksesnya baru dicabut."""

    def revoke(self, camera_ids: set[str]) -> None: ...


class AccountAdmin(Protocol):
    def create(self, email: str, password: str) -> str: ...
    def find_uid(self, email: str) -> str | None: ...
    def set_password(self, uid: str, password: str) -> None: ...
    def set_disabled(self, uid: str, disabled: bool) -> None: ...
    def delete(self, uid: str) -> None: ...


class AuthFailure(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


DISABLED_MESSAGE = "Akun ini dinonaktifkan"


class Identity:
    def __init__(
        self,
        verifier: TokenVerifier | None,
        directory: UserDirectory | None,
        profile_ttl_s: float = PROFILE_TTL_S,
        token_ttl_s: float = TOKEN_TTL_S,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._verifier = verifier
        self._directory = directory
        self._profile_ttl = profile_ttl_s
        self._token_ttl = token_ttl_s
        self._clock = clock
        # uid None = token ditolak; disimpan juga supaya segmen HLS tidak memeriksa ulang tiap detik.
        self._tokens: dict[str, tuple[str | None, float]] = {}
        self._profiles: dict[str, tuple[UserProfile | None, float]] = {}
        self._lock = threading.Lock()

    @property
    def enabled(self) -> bool:
        return self._verifier is not None and self._directory is not None

    def invalidate(self, uid: str) -> None:
        with self._lock:
            self._profiles.pop(uid, None)

    def viewer_from_header(self, authorization: str | None) -> Viewer | None:
        if not authorization:
            return None
        scheme, _, token = authorization.partition(" ")
        token = token.strip()
        if scheme.lower() != "bearer" or not token:
            raise AuthFailure(401, "Token tidak valid")
        return self._viewer(token)

    def viewer_from_token(self, token: str) -> Viewer | None:
        try:
            return self._viewer(token)
        except AuthFailure:
            return None

    def _viewer(self, token: str) -> Viewer:
        if not self.enabled:
            raise AuthFailure(401, "Login belum dipasang di server")
        uid = self._uid(token)
        profile = self._profile(uid)
        if profile is None or profile.disabled:
            raise AuthFailure(403, DISABLED_MESSAGE)
        return Viewer(
            uid=profile.uid,
            username=profile.username,
            role=profile.role,
            allowed_camera_ids=frozenset(profile.allowed_camera_ids),
        )

    def _uid(self, token: str) -> str:
        now = self._clock()
        with self._lock:
            hit = self._tokens.get(token)
        if hit and hit[1] > now:
            if hit[0] is None:
                raise AuthFailure(401, "Token tidak valid")
            return hit[0]
        uid: str | None
        try:
            uid = self._verifier.verify(token)  # type: ignore[union-attr]
        except Exception as e:  # noqa: BLE001 - token apa pun yang gagal diperiksa berarti tidak sah
            uid = None
            log.warning("Token ditolak: %s", _redact(str(e)))
        with self._lock:
            if len(self._tokens) >= _MAX_CACHE:
                self._tokens.clear()
            self._tokens[token] = (uid, now + self._token_ttl)
        if uid is None:
            raise AuthFailure(401, "Token tidak valid")
        return uid

    def _profile(self, uid: str) -> UserProfile | None:
        now = self._clock()
        with self._lock:
            hit = self._profiles.get(uid)
            if hit and hit[1] > now:
                return hit[0]
        profile = self._directory.get(uid)  # type: ignore[union-attr]
        with self._lock:
            if len(self._profiles) >= _MAX_CACHE:
                self._profiles.clear()
            self._profiles[uid] = (profile, now + self._profile_ttl)
        return profile
