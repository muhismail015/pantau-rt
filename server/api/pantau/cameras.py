"""Data kamera dan penyimpanannya di data/cameras.json."""

from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from pydantic.alias_generators import to_camel

CAMERA_ID_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"
FILE_VERSION = 1

# Password boleh berisi '@', ':' atau '/', jadi pemisah userinfo adalah '@' terakhir
# yang diikuti host tanpa '@' atau '/'.
_RTSP_RE = re.compile(r"^(?P<scheme>rtsps?://)(?:(?P<user>[^:@/]*)(?::(?P<password>.*))?@)?(?P<host>[^@/]+)(?P<rest>/.*)?$")


class _Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Camera(_Model):
    id: str = Field(pattern=CAMERA_ID_PATTERN)
    name: str = Field(min_length=1, max_length=60)
    main_url: str
    sub_url: str | None = None
    is_public: bool = False
    locked_private: bool = False
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    # Arah pandang kamera di peta, derajat searah jarum jam dari utara.
    heading: int | None = Field(default=None, ge=0, le=359)
    order: int = 0
    # Buat sub-stream 640x360 di server dengan ffmpeg (untuk kamera yang sub-stream aslinya besar).
    transcode_sub: bool = False
    # Topik forum di grup Telegram rekaman (Fase 4). Kosong = rekaman kamera ini tidak ditampilkan.
    telegram_topic: int | None = Field(default=None, ge=1)

    @field_validator("main_url", "sub_url")
    @classmethod
    def _must_be_rtsp(cls, v: str | None) -> str | None:
        if v is not None and not v.startswith(("rtsp://", "rtsps://")):
            raise ValueError("URL kamera harus diawali rtsp://")
        return v

    @model_validator(mode="after")
    def _locked_cannot_be_public(self) -> Camera:
        if self.is_public and self.locked_private:
            raise ValueError("kamera terkunci privat tidak boleh publik")
        return self

    def sub_source(self) -> str:
        return self.sub_url or self.main_url

    def visible_to_public(self) -> bool:
        return self.is_public and not self.locked_private


class CameraPatch(_Model):
    name: str | None = None
    main_url: str | None = None
    sub_url: str | None = None
    is_public: bool | None = None
    locked_private: bool | None = None
    lat: float | None = None
    lng: float | None = None
    heading: int | None = None
    order: int | None = None
    transcode_sub: bool | None = None
    telegram_topic: int | None = None


class CameraStoreError(Exception):
    pass


class CameraNotFound(CameraStoreError):
    pass


def slugify_id(name: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40].strip("-") or "kamera"
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def rtsp_parts(url: str) -> tuple[str | None, str | None, str, str]:
    """(user, password, host[:port], sisa path). Melempar ValueError kalau bukan URL RTSP."""
    m = _RTSP_RE.match(url)
    if not m:
        raise ValueError("bukan URL RTSP")
    return m["user"], m["password"], m["host"], m["rest"] or ""


def mask_rtsp(url: str) -> str:
    m = _RTSP_RE.match(url)
    if not m or m["password"] is None:
        return url
    return f"{m['scheme']}{m['user']}:***@{m['host']}{m['rest'] or ''}"


_RTSP_IN_TEXT = re.compile(r"rtsps?://\S+")


def scrub_rtsp(text: str) -> str:
    """Samarkan password di setiap URL RTSP yang muncul dalam teks bebas (pesan error, log)."""
    return _RTSP_IN_TEXT.sub(lambda m: mask_rtsp(m.group(0)), text)


def _validation_message(e: ValidationError) -> str:
    return "; ".join(f"{'.'.join(map(str, err['loc']))}: {err['msg']}" for err in e.errors(include_input=False))


class CameraStore:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.Lock()
        self._cameras: dict[str, Camera] = {}

    @property
    def exists(self) -> bool:
        return self.path.exists()

    def load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            items = raw["cameras"]
            cameras = [Camera.model_validate(item) for item in items]
        except ValidationError as e:
            raise CameraStoreError(f"{self.path} berisi kamera tidak valid: {_validation_message(e)}") from None
        except (OSError, ValueError, KeyError, TypeError) as e:
            raise CameraStoreError(f"{self.path} tidak bisa dibaca: {type(e).__name__}") from None
        with self._lock:
            self._cameras = self._index(cameras)

    def all(self) -> list[Camera]:
        with self._lock:
            return sorted(self._cameras.values(), key=lambda c: (c.order, c.id))

    def get(self, camera_id: str) -> Camera | None:
        with self._lock:
            return self._cameras.get(camera_id)

    def replace_all(self, cameras: list[Camera]) -> None:
        indexed = self._index(cameras)
        with self._lock:
            self._write(indexed)
            self._cameras = indexed

    def update(self, camera_id: str, patch: CameraPatch) -> Camera:
        with self._lock:
            current = self._cameras.get(camera_id)
            if current is None:
                raise CameraNotFound(camera_id)
            data: dict[str, Any] = current.model_dump()
            data.update({k: getattr(patch, k) for k in patch.model_fields_set})
            try:
                updated = Camera.model_validate(data)
            except ValidationError as e:
                raise CameraStoreError(_validation_message(e)) from None
            new = dict(self._cameras)
            new[camera_id] = updated
            self._write(new)
            self._cameras = new
            return updated

    def add(self, camera: Camera) -> Camera:
        with self._lock:
            if camera.id in self._cameras:
                raise CameraStoreError(f"ID kamera ganda: {camera.id}")
            order = max((c.order for c in self._cameras.values()), default=-1) + 1
            added = camera.model_copy(update={"order": order})
            new = dict(self._cameras)
            new[added.id] = added
            self._write(new)
            self._cameras = new
            return added

    def delete(self, camera_id: str) -> None:
        with self._lock:
            if camera_id not in self._cameras:
                raise CameraNotFound(camera_id)
            new = {k: v for k, v in self._cameras.items() if k != camera_id}
            self._write(new)
            self._cameras = new

    @staticmethod
    def _index(cameras: list[Camera]) -> dict[str, Camera]:
        indexed: dict[str, Camera] = {}
        for c in cameras:
            if c.id in indexed:
                raise CameraStoreError(f"ID kamera ganda: {c.id}")
            indexed[c.id] = c
        return indexed

    def _write(self, cameras: dict[str, Camera]) -> None:
        payload = {
            "version": FILE_VERSION,
            "cameras": [c.model_dump(by_alias=True) for c in sorted(cameras.values(), key=lambda c: (c.order, c.id))],
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(self.path.name + ".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self.path)
