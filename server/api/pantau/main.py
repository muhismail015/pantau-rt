"""Aplikasi FastAPI Pantau."""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Callable, Mapping
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse

from pydantic import BaseModel, Field, ValidationError, model_validator

from pantau.access import AuthRequest, can_view, is_allowed
from pantau.catalog import Catalog
from pantau.media import MediaCache
from pantau.scanner import Scanner, Source
from pantau.telegram import make_source_factory
from pantau.cameras import Camera, CameraPatch, CameraStore, CameraStoreError
from pantau.firebase import FirebaseServices, load_firebase
from pantau.identity import AuthFailure, Identity, Revoker, Viewer
from pantau.signing import sign_snapshot, verify_snapshot
from pantau.users import users_router
from pantau.recordings_api import recordings_router
from pantau.admin_cameras import Probe, admin_cameras_router
from pantau.probe import probe_url
from pantau.mediamtx import MediaMTXClient, SessionRevoker, sync_forever
from pantau.seed import ensure_seeded
from pantau.status import Grab, Reach, StatusTracker, grab_snapshot, tcp_reachable

log = logging.getLogger("pantau")


DEFAULT_MAP_CENTER: tuple[float, float, int] = (-2.5, 118.0, 5)  # seluruh Indonesia
DEFAULT_TIMEZONE = "Asia/Jakarta"
DEFAULT_MAP_ZOOM = 17  # dipakai bila hanya "lat, lng" (salinan dari Google Maps)


def _parse_map_center(raw: str) -> tuple[float, float, int]:
    try:
        parts = raw.split(",")
        if len(parts) == 2:
            parts.append(str(DEFAULT_MAP_ZOOM))
        lat_s, lng_s, zoom_s = parts
        lat, lng, zoom = float(lat_s), float(lng_s), int(zoom_s)
        if not (-90 <= lat <= 90 and -180 <= lng <= 180 and 1 <= zoom <= 19):
            raise ValueError
        return lat, lng, zoom
    except ValueError:
        log.warning("PANTAU_MAP_CENTER harus berformat lat,lng,zoom; memakai bawaan")
        return DEFAULT_MAP_CENTER


class LocationBody(BaseModel):
    lat: float | None = Field(ge=-90, le=90)
    lng: float | None = Field(ge=-180, le=180)
    heading: int | None = Field(default=None, ge=0, le=359)

    @model_validator(mode="after")
    def _both_or_neither(self) -> LocationBody:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat dan lng harus diisi keduanya atau dikosongkan keduanya")
        return self


def _entry(request: Request) -> str:
    return "local" if request.headers.get("x-pantau-entry") == "local" else "public"


_FIREBASE_WEB_ENV = {
    "apiKey": "FIREBASE_WEB_API_KEY",
    "authDomain": "FIREBASE_WEB_AUTH_DOMAIN",
    "projectId": "FIREBASE_WEB_PROJECT_ID",
    "appId": "FIREBASE_WEB_APP_ID",
}


class _Denied(Exception):
    def __init__(self, response: Response) -> None:
        self.response = response


@dataclass
class Settings:
    data_dir: Path = Path("/data")
    mediamtx_api_url: str = "http://mediamtx:9997"
    probe_interval_s: float = 60
    snapshot_interval_s: float = 300
    sync_interval_s: float = 30
    internal_secret: str | None = None  # kunci akun ffmpeg internal (PANTAU_INTERNAL_SECRET)
    map_center: tuple[float, float, int] = DEFAULT_MAP_CENTER
    firebase_web: dict[str, str] | None = None  # konfigurasi web Firebase (bukan rahasia)
    turnstile_site_key: str | None = None  # site key Cloudflare Turnstile untuk form login (bukan rahasia)
    telegram_api_id: int | None = None
    telegram_api_hash: str | None = field(default=None, repr=False)  # rahasia
    timezone: str = DEFAULT_TIMEZONE
    recording_cache_mb: int = 2048

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> Settings:
        s = cls()
        if env.get("PANTAU_DATA_DIR"):
            s.data_dir = Path(env["PANTAU_DATA_DIR"])
        if env.get("PANTAU_MEDIAMTX_API"):
            s.mediamtx_api_url = env["PANTAU_MEDIAMTX_API"]
        s.internal_secret = env.get("PANTAU_INTERNAL_SECRET") or None
        if env.get("PANTAU_MAP_CENTER"):
            s.map_center = _parse_map_center(env["PANTAU_MAP_CENTER"])
        web = {key: (env.get(var) or "").strip() for key, var in _FIREBASE_WEB_ENV.items()}
        s.firebase_web = web if all(web.values()) else None
        s.turnstile_site_key = (env.get("TURNSTILE_SITE_KEY") or "").strip() or None
        raw_id = (env.get("TELEGRAM_API_ID") or "").strip()
        if raw_id.isdigit():
            s.telegram_api_id = int(raw_id)
        elif raw_id:
            log.warning("TELEGRAM_API_ID harus berupa angka; rekaman Telegram dimatikan")
        s.telegram_api_hash = (env.get("TELEGRAM_API_HASH") or "").strip() or None
        if env.get("PANTAU_TIMEZONE"):
            try:
                ZoneInfo(env["PANTAU_TIMEZONE"])
                s.timezone = env["PANTAU_TIMEZONE"]
            except (ZoneInfoNotFoundError, ValueError):
                log.warning("PANTAU_TIMEZONE tidak dikenal; memakai %s", DEFAULT_TIMEZONE)
        raw_cache = (env.get("PANTAU_RECORDING_CACHE_MB") or "").strip()
        if raw_cache.isdigit() and int(raw_cache) > 0:
            s.recording_cache_mb = int(raw_cache)
        return s


def _iso(value: Any) -> str | None:
    return value.isoformat() if value else None


def create_app(
    settings: Settings,
    env: Mapping[str, str] | None = None,
    mediamtx: MediaMTXClient | None = None,
    reach: Reach | None = None,
    grab: Grab | None = None,
    start_background: bool = True,
    firebase: FirebaseServices | None = None,
    probe: Probe | None = None,
    revoker: Revoker | None = None,
    recordings_source: Callable[[], Source | None] | None = None,
    clock: Callable[[], float] = time.time,
) -> FastAPI:
    store = CameraStore(settings.data_dir / "cameras.json")
    identity = Identity(firebase.verifier, firebase.directory) if firebase else Identity(None, None)
    sync_wake = asyncio.Event()
    session_revoker = SessionRevoker()
    revoke = revoker or session_revoker
    catalog = Catalog(settings.data_dir / "recordings.db")
    media_cache = MediaCache(settings.data_dir / "recordings-cache", settings.recording_cache_mb * 1024 * 1024)
    scanner = Scanner(catalog, media_cache, recordings_source or make_source_factory(
        settings.telegram_api_id, settings.telegram_api_hash, settings.data_dir,
    ))
    status = StatusTracker(store, settings.data_dir / "snapshots", reach=reach or tcp_reachable, grab=grab or grab_snapshot)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if not logging.getLogger().handlers:
            logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
        logging.getLogger("httpx").setLevel(logging.WARNING)  # sync tiap 30 detik, jangan banjiri log
        logging.getLogger("telethon").setLevel(logging.WARNING)
        seeded = ensure_seeded(store, env if env is not None else os.environ)
        log.info("%d kamera dimuat%s", len(store.all()), " (impor awal dari env)" if seeded else "")
        stop = asyncio.Event()
        tasks: list[asyncio.Task] = []
        client = mediamtx
        if start_background:
            client = client or MediaMTXClient(settings.mediamtx_api_url, internal_secret=settings.internal_secret)
            tasks.append(asyncio.create_task(sync_forever(client, store, settings.sync_interval_s, stop, sync_wake)))
            tasks.append(asyncio.create_task(status.run(settings.probe_interval_s, settings.snapshot_interval_s, stop)))
            tasks.append(asyncio.create_task(session_revoker.run(client, stop)))
            tasks.append(asyncio.create_task(scanner.run(stop)))
        try:
            yield
        finally:
            stop.set()
            for t in tasks:
                t.cancel()
                with suppress(asyncio.CancelledError, Exception):
                    await t
            if client is not None and mediamtx is None:
                await client.aclose()

    app = FastAPI(title="Pantau API", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.identity = identity
    app.state.store = store
    app.state.sync_wake = sync_wake
    app.state.catalog = catalog
    app.state.scanner = scanner
    app.state.media_cache = media_cache
    app.state.status = status
    app.include_router(admin_cameras_router(
        identity, store, status, firebase.directory if firebase else None, sync_wake, probe or probe_url, revoke,
    ))
    app.include_router(recordings_router(
        identity, store, catalog, scanner, media_cache, settings.internal_secret, ZoneInfo(settings.timezone), clock,
    ))
    app.include_router(users_router(
        identity, firebase.directory if firebase else None, firebase.accounts if firebase else None, store, revoke,
    ))

    @app.get("/api/health")
    def health() -> dict[str, bool]:
        return {"ok": True}

    @app.exception_handler(_Denied)
    async def _denied(_request: Request, exc: _Denied) -> Response:
        return exc.response

    def viewer_of(request: Request) -> Viewer | None:
        try:
            return identity.viewer_from_header(request.headers.get("authorization"))
        except AuthFailure as e:
            raise _Denied(JSONResponse({"detail": e.message}, status_code=e.status)) from None

    def snapshot_url(c: Camera) -> str | None:
        base = f"/api/cameras/{c.id}/snapshot.jpg"
        if c.visible_to_public():
            return base
        if not settings.internal_secret:
            return None
        return f"{base}?{sign_snapshot(c.id, settings.internal_secret, time.time())}"

    def camera_view(c: Camera, viewer: Viewer | None, entry: str) -> dict[str, Any]:
        st = status.get(c.id)
        main = viewer is not None and entry == "local"
        data: dict[str, Any] = {
            "id": c.id,
            "name": c.name,
            "lat": c.lat,
            "lng": c.lng,
            "heading": c.heading,
            "online": st.online,
            "snapshotAt": _iso(st.snapshot_at),
            "snapshot": snapshot_url(c),
            "hls": f"/stream/{c.id}/sub/index.m3u8",
            "whep": f"/webrtc/{c.id}/sub/whep",
            "hlsMain": f"/stream/{c.id}/main/index.m3u8" if main else None,
            "whepMain": f"/webrtc/{c.id}/main/whep" if main else None,
        }
        if viewer is not None and viewer.is_admin:
            data["isPublic"] = c.is_public
            data["lockedPrivate"] = c.locked_private
        return data

    @app.get("/api/config")
    def config(request: Request) -> dict[str, Any]:
        viewer = viewer_of(request)
        lat, lng, zoom = settings.map_center
        return {
            "entry": _entry(request),
            "map": {"lat": lat, "lng": lng, "zoom": zoom},
            "firebase": settings.firebase_web if identity.enabled else None,
            "turnstileSiteKey": settings.turnstile_site_key if identity.enabled else None,
            "viewer": {"username": viewer.username, "role": viewer.role} if viewer else None,
            "timezone": settings.timezone,
        }

    @app.get("/api/cameras")
    def cameras(request: Request) -> list[dict[str, Any]]:
        viewer = viewer_of(request)
        entry = _entry(request)
        return [camera_view(c, viewer, entry) for c in store.all() if can_view(viewer, c, "sub")]

    @app.get("/api/cameras/stats")
    def camera_stats() -> dict[str, int]:
        # Hanya angka untuk semua kamera, termasuk privat: tanpa nama atau id.
        cams = store.all()
        states = [status.get(c.id).online for c in cams]
        return {
            "total": len(cams),
            "public": sum(c.visible_to_public() for c in cams),
            "online": states.count(True),
            "offline": states.count(False),
            "unknown": states.count(None),
        }

    @app.patch("/api/cameras/{camera_id}/location")
    async def set_location(camera_id: str, request: Request) -> Response:
        viewer = await asyncio.to_thread(viewer_of, request)
        if viewer is None or not viewer.is_admin:
            return JSONResponse({"detail": "Atur titik khusus admin"}, status_code=403)
        if store.get(camera_id) is None:
            return JSONResponse({"detail": "Kamera tidak ditemukan"}, status_code=404)
        try:
            body = LocationBody.model_validate_json(await request.body())
            patch = CameraPatch(lat=body.lat, lng=body.lng)
            # Heading hanya berubah bila dikirim (menyeret titik tidak mengirimnya); titik dihapus = arah ikut dihapus.
            if body.lat is None:
                patch.heading = None
            elif "heading" in body.model_fields_set:
                patch.heading = body.heading
            updated = store.update(camera_id, patch)
        except (ValidationError, CameraStoreError) as e:
            return JSONResponse({"detail": "Titik tidak valid", "error": str(e).splitlines()[0]}, status_code=422)
        return JSONResponse(camera_view(updated, viewer, _entry(request)))

    @app.get("/api/cameras/{camera_id}/snapshot.jpg")
    def snapshot(camera_id: str, exp: str = "", sig: str = "") -> Response:
        cam = store.get(camera_id)
        signed = bool(settings.internal_secret) and verify_snapshot(
            camera_id, exp, sig, settings.internal_secret or "", time.time()
        )
        if cam is None or not (cam.visible_to_public() or signed):
            return JSONResponse({"detail": "tidak ditemukan"}, status_code=404)
        path = status.snapshot_path(cam.id)
        if not path.is_file():
            return JSONResponse({"detail": "belum ada snapshot"}, status_code=404)
        return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "no-cache"})

    @app.post("/api/mediamtx/auth")
    async def mediamtx_auth(request: Request) -> Response:
        try:
            body = await request.json()
            req = AuthRequest(
                action=str(body["action"]),
                path=str(body["path"]),
                token=body.get("token") or None,
                user=str(body.get("user") or ""),
                password=str(body.get("password") or ""),
                ip=str(body.get("ip") or ""),
                query=str(body.get("query") or ""),
            )
        except Exception:  # noqa: BLE001 - body rusak berarti ditolak
            return Response(status_code=401)
        # Cek profil bisa memanggil Firestore: jalankan di thread supaya loop tidak tertahan.
        allowed = await asyncio.to_thread(is_allowed, req, store, settings.internal_secret, identity)
        return Response(status_code=200 if allowed else 401)

    return app


def __getattr__(name: str) -> Any:
    # `pantau.main:app` untuk uvicorn, dibuat saat diminta supaya impor modul di tes tidak menyentuh /data.
    if name == "app":
        app = create_app(Settings.from_env(os.environ), firebase=load_firebase(os.environ))
        globals()["app"] = app
        return app
    raise AttributeError(name)
