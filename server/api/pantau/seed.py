"""Impor awal kamera dari variabel lingkungan CAM{n}_*.

Hanya dipakai sekali, saat data/cameras.json belum ada. Setelah itu file data
yang menjadi sumber kebenaran, supaya perubahan dari dashboard tidak tertimpa.
"""

from __future__ import annotations

from collections.abc import Mapping

from pydantic import ValidationError

from pantau.cameras import Camera, CameraStore, _validation_message

_BOOLS = {"true": True, "false": False}


def _bool(env: Mapping[str, str], key: str) -> bool:
    raw = env.get(key, "false").strip().lower()
    if raw not in _BOOLS:
        raise ValueError(f"{key} harus 'true' atau 'false'")
    return _BOOLS[raw]


def cameras_from_env(env: Mapping[str, str]) -> list[Camera]:
    cameras: list[Camera] = []
    n = 1
    while f"CAM{n}_ID" in env:
        prefix = f"CAM{n}"
        main = env.get(f"{prefix}_MAIN", "").strip()
        if not main:
            raise ValueError(f"{prefix}_MAIN wajib diisi")
        try:
            cameras.append(Camera(
                id=env[f"{prefix}_ID"].strip(),
                name=env.get(f"{prefix}_NAME", "").strip(),
                main_url=main,
                sub_url=env.get(f"{prefix}_SUB", "").strip() or None,
                is_public=_bool(env, f"{prefix}_PUBLIC"),
                locked_private=_bool(env, f"{prefix}_LOCKED"),
                transcode_sub=_bool(env, f"{prefix}_TRANSCODE"),
                order=n,
            ))
        except ValidationError as e:
            raise ValueError(f"{prefix}_* tidak valid: {_validation_message(e)}") from None
        n += 1
    return cameras


def ensure_seeded(store: CameraStore, env: Mapping[str, str]) -> bool:
    if store.exists:
        store.load()
        return False
    cameras = cameras_from_env(env)
    if not cameras:
        # Jangan tulis file kosong: setelah file ada, env tidak dibaca lagi,
        # jadi salah isi env di deploy pertama akan "terkunci" tanpa kamera.
        raise ValueError("data/cameras.json belum ada dan env tidak berisi CAM1_ID; isi CAM{n}_* di .env")
    store.replace_all(cameras)
    return True
