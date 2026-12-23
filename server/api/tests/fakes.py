"""Pengganti Firebase untuk tes. Tidak ada tes yang memanggil Firebase sungguhan."""

from __future__ import annotations

import asyncio
from dataclasses import replace

from pantau.identity import AccountExists, InvalidToken, UserProfile


class FakeVerifier:
    def __init__(self, tokens: dict[str, str] | None = None) -> None:
        self.tokens = dict(tokens or {})
        self.calls = 0

    def verify(self, token: str) -> str:
        self.calls += 1
        if token not in self.tokens:
            raise InvalidToken("token tidak dikenal")
        return self.tokens[token]


class FakeDirectory:
    def __init__(self, profiles: list[UserProfile] | None = None) -> None:
        self.profiles = {p.uid: p for p in profiles or []}

    def get(self, uid: str) -> UserProfile | None:
        return self.profiles.get(uid)

    def list(self) -> list[UserProfile]:
        return list(self.profiles.values())

    def put(self, profile: UserProfile) -> None:
        self.profiles[profile.uid] = profile

    def delete(self, uid: str) -> None:
        self.profiles.pop(uid, None)

    def remove_camera(self, camera_id: str) -> None:
        for uid, p in list(self.profiles.items()):
            if camera_id in p.allowed_camera_ids:
                ids = tuple(i for i in p.allowed_camera_ids if i != camera_id)
                self.profiles[uid] = replace(p, allowed_camera_ids=ids)


class FakeAccounts:
    def __init__(self) -> None:
        self.emails: dict[str, str] = {}  # email -> uid
        self.passwords: dict[str, str] = {}
        self.disabled: dict[str, bool] = {}
        self._next = 1

    def create(self, email: str, password: str) -> str:
        if email in self.emails:
            raise AccountExists(email)
        uid = f"uid-{self._next}"
        self._next += 1
        self.emails[email] = uid
        self.passwords[uid] = password
        return uid

    def find_uid(self, email: str) -> str | None:
        return self.emails.get(email)

    def set_password(self, uid: str, password: str) -> None:
        self.passwords[uid] = password

    def set_disabled(self, uid: str, disabled: bool) -> None:
        self.disabled[uid] = disabled

    def delete(self, uid: str) -> None:
        self.emails = {e: u for e, u in self.emails.items() if u != uid}
        self.passwords.pop(uid, None)


AYAH = UserProfile(uid="u-ayah", username="ayah", role="user", allowed_camera_ids=("rumah-depan",), disabled=False)
IBU = UserProfile(uid="u-ibu", username="ibu", role="admin", allowed_camera_ids=(), disabled=False)
ADIK = UserProfile(uid="u-adik", username="adik", role="user", allowed_camera_ids=(), disabled=False)
TOKENS = {"t-ayah": "u-ayah", "t-ibu": "u-ibu", "t-adik": "u-adik"}


class FakeRevoker:
    """Mencatat kamera yang sesi penontonnya harus diputus."""

    def __init__(self) -> None:
        self.revoked: list[set[str]] = []

    def revoke(self, camera_ids: set[str]) -> None:
        self.revoked.append(set(camera_ids))


class FakeSource:
    """Pengganti Telegram untuk pemindai: pesan disimpan urut ID naik."""

    def __init__(self, messages=None, chat_id: int = 100, title: str = "CCTV Rumah", topics=None) -> None:
        self.messages = list(messages or [])
        self.chat_id = chat_id
        self.title = title
        self.topic_names = dict(topics or {2: "Musholla Depan"})
        self.fail_on_connect: Exception | None = None
        self.hang_on_connect = False
        self.configured = True
        self.connects = 0
        self.disconnects = 0
        self.history_calls: list[dict] = []
        self.read_order: list[int] = []
        self.downloads: list[tuple[int, str]] = []
        self.content = b"isi-media"
        self.download_error: Exception | None = None
        # Bila diisi (threading.Event), unduhan berhenti di tengah sampai event di-set: untuk tes putar sambil unduh.
        self.hold = None
        self._new = None
        self._deleted = None

    async def connect(self):
        from pantau.scanner import GroupInfo
        self.connects += 1
        if self.hang_on_connect:
            self.hang_on_connect = False
            await asyncio.Event().wait()
        if self.fail_on_connect is not None:
            err, self.fail_on_connect = self.fail_on_connect, None
            raise err
        return GroupInfo(self.chat_id, self.title)

    async def topics(self):
        return dict(self.topic_names)

    async def history(self, *, offset_id: int = 0, min_id: int = 0, newest_first: bool = True):
        self.history_calls.append({"offset_id": offset_id, "min_id": min_id, "newest_first": newest_first})
        items = [m for m in self.messages if m.message_id > min_id and (offset_id == 0 or m.message_id < offset_id)]
        items.sort(key=lambda m: m.message_id, reverse=newest_first)
        for m in items:
            self.read_order.append(m.message_id)
            yield m

    def on_new(self, callback) -> None:
        self._new = callback

    def on_deleted(self, callback) -> None:
        self._deleted = callback

    async def emit_new(self, m) -> None:
        self.messages.append(m)
        await self._new(m)

    async def emit_deleted(self, ids) -> None:
        await self._deleted(list(ids))

    async def download(self, message_id: int, variant: str, dest, progress=None) -> None:
        self.downloads.append((message_id, variant))
        if self.download_error is not None:
            raise self.download_error
        if self.hold is not None:
            half = len(self.content) // 2
            with open(dest, "wb") as f:
                f.write(self.content[:half])
            if progress is not None:
                progress(half, len(self.content))
            while not self.hold.is_set():
                await asyncio.sleep(0.01)
            with open(dest, "ab") as f:
                f.write(self.content[half:])
            return
        if progress is not None:
            progress(len(self.content), len(self.content))
        dest.write_bytes(self.content)

    def still_configured(self) -> bool:
        return self.configured

    async def disconnect(self) -> None:
        self.disconnects += 1
