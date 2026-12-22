"""Sambungan ke grup Telegram rekaman lewat Telethon, memakai akun nomor khusus.

Login dilakukan sekali oleh pemilik di terminal:
    docker compose -p pantau exec -it api python -m pantau.telegram login

Sesi tersimpan di data/telegram.session dan grup pilihan di data/telegram.json. Keduanya rahasia:
sesi itu sama dengan akses penuh ke akun Telegram tersebut.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from collections.abc import AsyncIterator, Awaitable, Callable
from getpass import getpass
from pathlib import Path
from typing import Any

from pantau.media import Progress, Variant
from pantau.scanner import GroupInfo, Incoming, Source, SourceUnauthorized

SESSION_FILE = "telegram"  # Telethon menambah .session
CONFIG_FILE = "telegram.json"
FLOOD_SLEEP_S = 900  # tunggu otomatis bila Telegram meminta jeda, sampai 15 menit
LOGOUT_WAIT_S = 35  # pemindai mengecek telegram.json tiap 30 detik


def topic_of(message: Any) -> int | None:
    """Topik forum pesan. Pesan di General tidak punya header topik."""
    reply = getattr(message, "reply_to", None)
    if reply is None or not getattr(reply, "forum_topic", False):
        return None
    return getattr(reply, "reply_to_top_id", None) or getattr(reply, "reply_to_msg_id", None)


def _kind(message: Any) -> str | None:
    if getattr(message, "photo", None) is not None:
        return "photo"
    if getattr(message, "video", None) is not None:
        return "video"
    file = getattr(message, "file", None)
    if getattr(message, "document", None) is not None and str(getattr(file, "mime_type", "") or "").startswith("video/"):
        return "video"
    return None


def to_incoming(message: Any, from_bot: bool) -> Incoming:
    file = getattr(message, "file", None)
    duration = getattr(file, "duration", None)
    return Incoming(
        message_id=int(message.id),
        topic_id=topic_of(message),
        kind=_kind(message),  # type: ignore[arg-type]
        taken_at=message.date.timestamp(),
        from_bot=from_bot,
        caption=message.message or "",
        size=getattr(file, "size", None),
        duration=float(duration) if duration is not None else None,
        width=getattr(file, "width", None),
        height=getattr(file, "height", None),
    )


def _read_config(data_dir: Path) -> dict[str, Any] | None:
    try:
        cfg = json.loads((data_dir / CONFIG_FILE).read_text(encoding="utf-8"))
        return {"chat_id": int(cfg["chat_id"]), "title": str(cfg.get("title") or "")}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _client(api_id: int, api_hash: str, data_dir: Path) -> Any:
    from telethon import TelegramClient

    client = TelegramClient(str(data_dir / SESSION_FILE), api_id, api_hash)
    client.flood_sleep_threshold = FLOOD_SLEEP_S
    return client


class TelethonSource:
    def __init__(self, api_id: int, api_hash: str, data_dir: Path) -> None:
        self.data_dir = data_dir
        self._client = _client(api_id, api_hash, data_dir)
        self._chat: Any = None
        self._bots: dict[int, bool] = {}

    async def connect(self) -> GroupInfo:
        cfg = _read_config(self.data_dir)
        if cfg is None:
            raise SourceUnauthorized
        await self._client.connect()
        if not await self._client.is_user_authorized():
            raise SourceUnauthorized
        self._chat = await self._resolve(cfg["chat_id"])
        return GroupInfo(cfg["chat_id"], cfg["title"])

    async def _resolve(self, chat_id: int) -> Any:
        try:
            return await self._client.get_input_entity(chat_id)
        except ValueError:
            async for dialog in self._client.iter_dialogs():
                if dialog.id == chat_id:
                    return dialog.input_entity
            raise

    async def topics(self) -> dict[int, str]:
        from telethon.tl.functions.messages import GetForumTopicsRequest
        from telethon.tl.types import ForumTopic

        result: dict[int, str] = {}
        offset_topic = 0
        while True:
            page = await self._client(GetForumTopicsRequest(
                peer=self._chat, offset_date=None, offset_id=0, offset_topic=offset_topic, limit=100,
            ))
            topics = [t for t in page.topics if isinstance(t, ForumTopic)]
            for t in topics:
                if t.id != 1:  # General
                    result[t.id] = t.title
            if len(page.topics) < 100 or not topics:
                return result
            offset_topic = topics[-1].id

    async def _from_bot(self, message: Any) -> bool:
        sender_id = getattr(message, "sender_id", None)
        if sender_id is None:
            return False
        if sender_id not in self._bots:
            sender = await message.get_sender()
            self._bots[sender_id] = bool(getattr(sender, "bot", False))
        return self._bots[sender_id]

    async def history(self, *, offset_id: int = 0, min_id: int = 0, newest_first: bool = True) -> AsyncIterator[Incoming]:
        async for message in self._client.iter_messages(
            self._chat, offset_id=offset_id, min_id=min_id, reverse=not newest_first,
        ):
            yield to_incoming(message, await self._from_bot(message))

    def on_new(self, callback: Callable[[Incoming], Awaitable[None]]) -> None:
        from telethon import events

        async def handler(event: Any) -> None:
            await callback(to_incoming(event.message, await self._from_bot(event.message)))

        self._client.add_event_handler(handler, events.NewMessage(chats=self._chat))

    def on_deleted(self, callback: Callable[[list[int]], Awaitable[None]]) -> None:
        from telethon import events

        async def handler(event: Any) -> None:
            await callback(list(event.deleted_ids))

        self._client.add_event_handler(handler, events.MessageDeleted(chats=self._chat))

    async def download(self, message_id: int, variant: Variant, dest: Path, progress: Progress | None = None) -> None:
        message = await self._client.get_messages(self._chat, ids=message_id)
        if message is None or message.media is None:
            raise FileNotFoundError(message_id)
        thumb = None
        if variant == "thumb" and getattr(message, "photo", None) is not None:
            sizes = [s for s in message.photo.sizes if getattr(s, "type", None) == "m"]
            thumb = sizes[0] if sizes else None
        with open(dest, "wb") as f:
            result = await self._client.download_media(message, file=f, thumb=thumb, progress_callback=progress)
        if result is None:
            raise FileNotFoundError(message_id)

    def still_configured(self) -> bool:
        return (self.data_dir / CONFIG_FILE).is_file()

    async def disconnect(self) -> None:
        await self._client.disconnect()


def make_source_factory(api_id: int | None, api_hash: str | None, data_dir: Path) -> Callable[[], Source | None]:
    def factory() -> Source | None:
        if not api_id or not api_hash:
            return None
        if _read_config(data_dir) is None or not (data_dir / f"{SESSION_FILE}.session").is_file():
            return None
        return TelethonSource(api_id, api_hash, data_dir)

    return factory


# --- CLI ---


def _secure(path: Path) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


async def _login(api_id: int, api_hash: str, data_dir: Path) -> int:
    client = _client(api_id, api_hash, data_dir)
    await client.start(
        phone=lambda: input("Nomor telepon (format +62...): "),
        code_callback=lambda: input("Kode dari aplikasi Telegram: "),
        password=lambda: getpass("Password verifikasi dua langkah: "),
    )
    try:
        groups = [d async for d in client.iter_dialogs() if d.is_group]
        if not groups:
            print("Akun ini belum bergabung ke grup mana pun. Undang dulu ke grup rekaman, lalu ulangi.")
            return 1
        print("\nGrup yang diikuti akun ini:")
        for i, d in enumerate(groups, 1):
            forum = " (forum)" if getattr(d.entity, "forum", False) else ""
            print(f"  {i}. {d.name}{forum}")
        while True:
            raw = input("Pilih nomor grup rekaman CCTV: ").strip()
            if raw.isdigit() and 1 <= int(raw) <= len(groups):
                break
            print(f"Ketik angka 1 sampai {len(groups)}.")
        chosen = groups[int(raw) - 1]
        config = data_dir / CONFIG_FILE
        config.write_text(json.dumps({"chat_id": chosen.id, "title": chosen.name}, ensure_ascii=False), encoding="utf-8")
        _secure(config)
        _secure(data_dir / f"{SESSION_FILE}.session")
        print(f"Tersambung ke grup {chosen.name}. Pemindaian mulai dalam 30 detik.")
        return 0
    finally:
        await client.disconnect()


async def _logout(api_id: int, api_hash: str, data_dir: Path, wait_s: float) -> int:
    (data_dir / CONFIG_FILE).unlink(missing_ok=True)
    session = data_dir / f"{SESSION_FILE}.session"
    if session.is_file():
        print("Menunggu pemindai berhenti...")
        await asyncio.sleep(wait_s)
        client = _client(api_id, api_hash, data_dir)
        await client.connect()
        try:
            if await client.is_user_authorized():
                await client.log_out()
        finally:
            await client.disconnect()
        session.unlink(missing_ok=True)
    print("Sesi Telegram dihapus.")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    command = args[0] if args else ""
    if command not in ("login", "logout"):
        print("Pemakaian: python -m pantau.telegram login|logout")
        return 2
    data_dir = Path(os.environ.get("PANTAU_DATA_DIR") or "/data")
    raw_id = (os.environ.get("TELEGRAM_API_ID") or "").strip()
    api_hash = (os.environ.get("TELEGRAM_API_HASH") or "").strip()
    if not raw_id.isdigit() or not api_hash:
        print("Isi TELEGRAM_API_ID dan TELEGRAM_API_HASH di server/.env dulu, lalu buat ulang container api.")
        return 2
    if command == "login":
        cfg = _read_config(data_dir)
        if cfg is not None:
            print(f"Sudah tersambung ke grup {cfg['title']}. Jalankan logout dulu kalau mau ganti.")
            return 1
        return asyncio.run(_login(int(raw_id), api_hash, data_dir))
    return asyncio.run(_logout(int(raw_id), api_hash, data_dir, LOGOUT_WAIT_S))


if __name__ == "__main__":
    raise SystemExit(main())
