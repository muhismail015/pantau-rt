"""Katalog rekaman Telegram di SQLite (data/recordings.db).

Katalog hanya salinan metadata: kalau hilang, pemindai membangunnya lagi dari riwayat grup.
"""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Collection, Iterable
from dataclasses import astuple, dataclass
from pathlib import Path
from typing import Literal

Kind = Literal["photo", "video"]

_COLUMNS = "message_id, topic_id, kind, taken_at, label, size, duration, width, height, caption"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS records (
    message_id INTEGER PRIMARY KEY,
    topic_id INTEGER,
    kind TEXT NOT NULL,
    taken_at REAL NOT NULL,
    label TEXT,
    size INTEGER,
    duration REAL,
    width INTEGER,
    height INTEGER,
    caption TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS records_topic_time ON records (topic_id, taken_at);
CREATE INDEX IF NOT EXISTS records_kind_time ON records (kind, taken_at);
CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


@dataclass(frozen=True)
class Record:
    message_id: int
    topic_id: int | None
    kind: Kind
    taken_at: float  # detik unix UTC
    label: str | None
    size: int | None = None
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    caption: str = ""


def _placeholders(n: int) -> str:
    return ",".join("?" * n)


class Catalog:
    def __init__(self, path: Path) -> None:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        # Naik di setiap tulisan; kunci cache turunan (mis. daftar hari berekaman) di proses ini.
        self.revision = 0
        self._db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.executescript(_SCHEMA)

    def _rows(self, sql: str, params: Iterable[object] = ()) -> list[Record]:
        with self._lock:
            return [Record(*row) for row in self._db.execute(sql, tuple(params))]

    def _one(self, sql: str, params: Iterable[object] = ()) -> object:
        with self._lock:
            row = self._db.execute(sql, tuple(params)).fetchone()
        return row[0] if row else None

    def add(self, records: Iterable[Record]) -> int:
        rows = [astuple(r) for r in records]
        if not rows:
            return 0
        with self._lock:
            self._db.executemany(f"INSERT OR REPLACE INTO records ({_COLUMNS}) VALUES ({_placeholders(10)})", rows)
            self.revision += 1
        return len(rows)

    def delete(self, message_ids: Iterable[int]) -> int:
        ids = list(message_ids)
        if not ids:
            return 0
        with self._lock:
            n = self._db.execute(f"DELETE FROM records WHERE message_id IN ({_placeholders(len(ids))})", ids).rowcount
            if n:
                self.revision += 1
            return n

    def get(self, message_id: int) -> Record | None:
        rows = self._rows(f"SELECT {_COLUMNS} FROM records WHERE message_id = ?", [message_id])
        return rows[0] if rows else None

    def in_range(self, topic_ids: Collection[int], start: float, end: float) -> list[Record]:
        if not topic_ids:
            return []
        ids = list(topic_ids)
        return self._rows(
            f"SELECT {_COLUMNS} FROM records WHERE topic_id IN ({_placeholders(len(ids))})"
            " AND taken_at >= ? AND taken_at < ? ORDER BY taken_at, message_id",
            [*ids, start, end],
        )

    def latest(self, topic_ids: Collection[int], kind: Kind, limit: int) -> list[Record]:
        if not topic_ids:
            return []
        ids = list(topic_ids)
        return self._rows(
            f"SELECT {_COLUMNS} FROM records WHERE kind = ? AND topic_id IN ({_placeholders(len(ids))})"
            " ORDER BY taken_at DESC, message_id DESC LIMIT ?",
            [kind, *ids, limit],
        )

    def topic_counts(self) -> dict[int | None, int]:
        with self._lock:
            return dict(self._db.execute("SELECT topic_id, COUNT(*) FROM records GROUP BY topic_id").fetchall())

    def count(self) -> int:
        return int(self._one("SELECT COUNT(*) FROM records") or 0)

    def oldest_taken_at(self) -> float | None:
        return self._one("SELECT MIN(taken_at) FROM records")  # type: ignore[return-value]

    def newest_message_id(self) -> int | None:
        return self._one("SELECT MAX(message_id) FROM records")  # type: ignore[return-value]

    def get_state(self, key: str) -> str | None:
        return self._one("SELECT value FROM state WHERE key = ?", [key])  # type: ignore[return-value]

    def set_state(self, key: str, value: str) -> None:
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)", (key, value))

    def bump_state(self, key: str, by: int = 1) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO state (key, value) VALUES (?, ?)"
                " ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + ? AS TEXT)",
                (key, str(by), by),
            )

    def clear(self) -> None:
        with self._lock:
            self._db.execute("DELETE FROM records")
            self._db.execute("DELETE FROM state")
            self.revision += 1
