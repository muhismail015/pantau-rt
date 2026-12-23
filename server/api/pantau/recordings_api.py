"""API rekaman: daftar kejadian per kamera dan tanggal, ringkasan, media, dan status pemindai."""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from pantau.access import can_view
from pantau.cameras import Camera, CameraStore
from pantau.catalog import Catalog, Record
from pantau.events import FETCH_MARGIN_S, Event, day_bounds, events_for_day, pair_events
from pantau.guards import admin_dependency
from pantau.identity import AuthFailure, Identity, Viewer
from pantau.media import MediaCache, MediaFetchError, Variant
from pantau.scanner import Scanner
from pantau.signing import sign_recording, verify_recording

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_MEDIA_TYPES = {"photo": "image/jpeg", "video": "video/mp4"}
LATEST_COUNT = 5
WEEK_DAYS = 7
DAYS_CACHE_MAX = 256


def _iso(ts: float | None) -> str | None:
    return datetime.fromtimestamp(ts, UTC).isoformat() if ts is not None else None


_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


def _byte_range(header: str | None, total: int) -> tuple[int, int] | None | bool:
    """(awal, akhir) inklusif; None = tanpa Range (seluruh file); False = di luar ukuran file."""
    if not header:
        return None
    m = _RANGE.match(header.strip())
    if m is None or (not m.group(1) and not m.group(2)):
        return None
    if not m.group(1):  # bytes=-N: N byte terakhir
        n = int(m.group(2))
        return (max(total - n, 0), total - 1) if n > 0 else False
    first = int(m.group(1))
    last = min(int(m.group(2)), total - 1) if m.group(2) else total - 1
    if first >= total or first > last:
        return False
    return first, last


def _not_found() -> JSONResponse:
    return JSONResponse({"detail": "tidak ditemukan"}, status_code=404)


def _parse_day(raw: str) -> date | None:
    if not _DATE_RE.match(raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _parse_month(raw: str) -> date | None:
    if not _MONTH_RE.match(raw) or not 1970 <= int(raw[:4]) <= 9000:
        return None
    return date.fromisoformat(f"{raw}-01")


def recordings_router(
    identity: Identity,
    store: CameraStore,
    catalog: Catalog,
    scanner: Scanner,
    cache: MediaCache,
    secret: str | None,
    tz: ZoneInfo,
    clock: Callable[[], float],
) -> APIRouter:
    router = APIRouter()

    def viewer_of(request: Request) -> Viewer | None:
        try:
            return identity.viewer_from_header(request.headers.get("authorization"))
        except AuthFailure as e:
            raise HTTPException(e.status, e.message) from None

    def by_topic() -> dict[int, Camera]:
        return {c.telegram_topic: c for c in store.all() if c.telegram_topic is not None}

    def media_url(camera_id: str, rec: Record | None, variant: Variant) -> str | None:
        chat_id = scanner.chat_id
        if rec is None or not secret or chat_id is None:
            return None
        signed = sign_recording(chat_id, camera_id, rec.message_id, secret, clock())
        return f"/api/recordings/media/{rec.message_id}?v={variant}&{signed}"

    def event_json(e: Event) -> dict[str, Any]:
        return {
            "at": _iso(e.at),
            "label": e.label,
            "photo": media_url(e.camera_id, e.photo, "full"),
            "thumb": media_url(e.camera_id, e.photo, "thumb"),
            "video": media_url(e.camera_id, e.video, "full"),
            "duration": e.video.duration if e.video else None,
        }

    def scan_json() -> dict[str, Any]:
        return {"state": scanner.status.state, "backfillDone": catalog.get_state("backfill_done") == "1"}

    @router.get("/api/recordings")
    def list_recordings(request: Request, camera: str = "", date: str = "") -> Any:  # noqa: A002
        viewer = viewer_of(request)
        cam = store.get(camera)
        if cam is None or not can_view(viewer, cam, "sub"):
            return JSONResponse({"detail": "Kamera tidak ditemukan"}, status_code=404)
        day = _parse_day(date)
        if day is None:
            return JSONResponse({"detail": "Tanggal tidak valid"}, status_code=422)
        body: dict[str, Any] = {"camera": cam.id, "date": day.isoformat(), "mapped": cam.telegram_topic is not None,
                                "scan": scan_json(), "events": []}
        if cam.telegram_topic is not None:
            start, end = day_bounds(day, tz)
            records = catalog.in_range([cam.telegram_topic], start - FETCH_MARGIN_S, end + FETCH_MARGIN_S)
            body["events"] = [event_json(e) for e in events_for_day(cam.id, records, day, tz)]
        return body

    @router.get("/api/recordings/summary")
    def summary(request: Request) -> Any:
        viewer = viewer_of(request)
        empty = {"connected": False, "today": 0, "week": 0, "latest": [], "days": [], "cameras": []}
        if scanner.chat_id is None:
            return empty
        visible = {c.telegram_topic: c for c in store.all() if c.telegram_topic is not None and can_view(viewer, c, "sub")}
        today = datetime.fromtimestamp(clock(), tz).date()
        today_start, end = day_bounds(today, tz)
        week_start, _ = day_bounds(today - timedelta(days=WEEK_DAYS - 1), tz)
        records = catalog.in_range(list(visible), week_start - FETCH_MARGIN_S, end + FETCH_MARGIN_S)
        days = [today - timedelta(days=WEEK_DAYS - 1 - i) for i in range(WEEK_DAYS)]
        today_count = week_count = 0
        per_camera = []
        for topic, cam in visible.items():
            daily = [0] * WEEK_DAYS
            for e in pair_events(cam.id, [r for r in records if r.topic_id == topic]):
                if week_start <= e.at < end:
                    daily[(datetime.fromtimestamp(e.at, tz).date() - days[0]).days] += 1
            week_count += sum(daily)
            today_count += daily[-1]
            per_camera.append({"id": cam.id, "name": cam.name, "today": daily[-1], "week": sum(daily), "daily": daily})
        latest = []
        for rec in catalog.latest(list(visible), "photo", LATEST_COUNT):
            cam = visible[rec.topic_id]  # type: ignore[index]
            latest.append({
                "cameraId": cam.id,
                "cameraName": cam.name,
                "at": _iso(rec.taken_at),
                "label": rec.label,
                "thumb": media_url(cam.id, rec, "thumb"),
                "date": datetime.fromtimestamp(rec.taken_at, tz).date().isoformat(),
            })
        return {
            "connected": True, "today": today_count, "week": week_count, "latest": latest,
            "days": [d.isoformat() for d in days], "cameras": per_camera,
        }

    days_cache: dict[tuple[str, int, str, int], list[str]] = {}

    @router.get("/api/recordings/days")
    def days_with_events(request: Request, camera: str = "", month: str = "") -> Any:
        viewer = viewer_of(request)
        cam = store.get(camera)
        if cam is None or not can_view(viewer, cam, "sub"):
            return JSONResponse({"detail": "Kamera tidak ditemukan"}, status_code=404)
        first = _parse_month(month)
        if first is None:
            return JSONResponse({"detail": "Bulan tidak valid"}, status_code=422)
        if cam.telegram_topic is None:
            return {"camera": cam.id, "month": month, "days": []}
        # Memasangkan sebulan rekaman memakan ~1 dtk CPU; hasilnya hanya berubah bila katalog berubah.
        key = (cam.id, cam.telegram_topic, month, catalog.revision)
        days = days_cache.get(key)
        if days is None:
            following = (first + timedelta(days=32)).replace(day=1)
            start, _ = day_bounds(first, tz)
            end, _ = day_bounds(following, tz)
            records = catalog.in_range([cam.telegram_topic], start - FETCH_MARGIN_S, end + FETCH_MARGIN_S)
            found = {datetime.fromtimestamp(e.at, tz).date().isoformat() for e in pair_events(cam.id, records) if start <= e.at < end}
            days = sorted(found)
            if len(days_cache) >= DAYS_CACHE_MAX:
                days_cache.clear()
            days_cache[key] = days
        return {"camera": cam.id, "month": month, "days": days}

    @router.get("/api/recordings/media/{message_id}")
    async def media(request: Request, message_id: int, v: str = "full", c: str = "", exp: str = "", sig: str = "") -> Response:
        chat_id = scanner.chat_id
        if not secret or chat_id is None or not verify_recording(chat_id, c, message_id, exp, sig, secret, clock()):
            return _not_found()
        rec = catalog.get(message_id)
        owner = by_topic().get(rec.topic_id) if rec is not None and rec.topic_id is not None else None
        if rec is None or owner is None or owner.id != c:
            return _not_found()
        variant: Variant = "thumb" if v == "thumb" and rec.kind == "photo" else "full"
        source = scanner.source
        if source is None and not (cache.root / f"{message_id}-{variant}").is_file():
            return JSONResponse({"detail": "Penyimpanan rekaman belum tersambung"}, status_code=503)

        async def fetch(mid: int, var: Variant, dest: Any, progress: Any) -> None:
            if source is None:
                raise ConnectionError("Penyimpanan rekaman belum tersambung")
            await source.download(mid, var, dest, progress)

        if rec.kind == "video" and not (cache.root / f"{message_id}-{variant}").is_file():
            # Putar sambil mengunduh: kirim byte yang sudah tiba tanpa menunggu file selesai.
            # Bila info durasi video ada di akhir file, browser meminta bagian akhir dan menunggu seperti biasa.
            cache.start(message_id, variant, fetch)
            total = await cache.wait_size(message_id, variant)
            if total is not None:
                return _growing_response(message_id, variant, total, request.headers.get("range"))

        try:
            path = await cache.path(message_id, variant, fetch)
        except MediaFetchError:
            return JSONResponse({"detail": "Gagal mengambil dari penyimpanan, coba lagi"}, status_code=502)
        return FileResponse(path, media_type=_MEDIA_TYPES[rec.kind], headers={"Cache-Control": "private, max-age=3600"})

    def _growing_response(message_id: int, variant: Variant, total: int, range_header: str | None) -> Response:
        span = _byte_range(range_header, total)
        if span is False:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{total}"})
        first, last = span if isinstance(span, tuple) else (0, total - 1)
        headers = {
            "Accept-Ranges": "bytes",
            "Content-Length": str(last - first + 1),
            # File belum utuh: jangan disimpan browser atau proxy, permintaan berikutnya dilayani dari cache server.
            "Cache-Control": "no-store",
        }
        if isinstance(span, tuple):
            headers["Content-Range"] = f"bytes {first}-{last}/{total}"
        return StreamingResponse(
            cache.stream(message_id, variant, first, last),
            status_code=206 if isinstance(span, tuple) else 200,
            media_type=_MEDIA_TYPES["video"],
            headers=headers,
        )

    @router.get("/api/recordings/media/{message_id}/progress")
    def media_progress(message_id: int, v: str = "full", c: str = "", exp: str = "", sig: str = "") -> Response:
        """Progres unduhan dari Telegram, supaya pemutar bisa menampilkan persentase. Tanda tangan sama dengan medianya."""
        chat_id = scanner.chat_id
        if not secret or chat_id is None or not verify_recording(chat_id, c, message_id, exp, sig, secret, clock()):
            return _not_found()
        rec = catalog.get(message_id)
        owner = by_topic().get(rec.topic_id) if rec is not None and rec.topic_id is not None else None
        if rec is None or owner is None or owner.id != c:
            return _not_found()
        variant: Variant = "thumb" if v == "thumb" and rec.kind == "photo" else "full"
        return JSONResponse(cache.status(message_id, variant), headers={"Cache-Control": "no-store"})

    @router.get("/api/admin/recordings", dependencies=[Depends(admin_dependency(identity))])
    def admin_status() -> dict[str, Any]:
        counts = catalog.topic_counts()
        cameras = by_topic()
        ids = sorted(set(scanner.topics) | {t for t in counts if t is not None})
        topics = [
            {
                "id": t,
                "title": scanner.topics.get(t) or f"Topik {t}",
                "cameraId": cameras[t].id if t in cameras else None,
                "cameraName": cameras[t].name if t in cameras else None,
                "count": counts.get(t, 0),
            }
            for t in ids
        ]
        return {
            "state": scanner.status.state,
            "message": scanner.status.message,
            "group": catalog.get_state("chat_title"),
            "count": catalog.count(),
            "oldest": _iso(catalog.oldest_taken_at()),
            "backfillDone": catalog.get_state("backfill_done") == "1",
            "skippedNonBot": int(catalog.get_state("skipped_non_bot") or 0),
            "topics": topics,
        }

    return router
