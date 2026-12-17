"""Kejadian rekaman: memasangkan foto awal kejadian dengan klip videonya, dan batas hari."""

from __future__ import annotations

import re
from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from pantau.catalog import Record

PAIR_WINDOW_S = 180
MAX_CLIP_S = 2 * 3600  # klip kejadian panjang (mobil parkir lama) tetap terpasang dengan fotonya di batas hari
FETCH_MARGIN_S = PAIR_WINDOW_S + MAX_CLIP_S  # pemanggil mengambil record [start - margin, end + margin) lalu menyaring Event.at

# Caption bot: "Peringatan: Terdeteksi {label} di {camera}!" dan "Rekaman Video: Event {label} di {camera}".
_LABEL_RES = (re.compile(r"Terdeteksi (?P<label>.+?) di "), re.compile(r"Event (?P<label>.+?) di "))


@dataclass(frozen=True)
class Event:
    camera_id: str
    at: float  # waktu foto, atau waktu video bila tanpa foto
    label: str | None
    photo: Record | None
    video: Record | None


def parse_label(caption: str) -> str | None:
    for pattern in _LABEL_RES:
        m = pattern.search(caption)
        if m:
            return m["label"].strip().lower() or None
    return None


def _labels_match(a: str | None, b: str | None) -> bool:
    return a is None or b is None or a == b


def pair_events(camera_id: str, records: list[Record]) -> list[Event]:
    """Satu video dipasangkan dengan foto terdekat sebelumnya yang dekat dengan awal klipnya.

    Bot mengirim foto saat kejadian mulai dan video setelah kejadian selesai, jadi jarak keduanya
    diukur dari awal klip (waktu video dikurangi durasinya), bukan dari waktu kirim video.
    """
    ordered = sorted(records, key=lambda r: (r.taken_at, r.message_id))
    photos = [r for r in ordered if r.kind == "photo"]
    photo_times = [p.taken_at for p in photos]
    used: set[int] = set()
    events: list[Event] = []
    for v in (r for r in ordered if r.kind == "video"):
        clip_start = v.taken_at - (v.duration or 0)
        match = None
        # Hanya foto di jendela [awal klip - 180 dtk, min(awal klip + 180 dtk, waktu video)] yang mungkin cocok.
        lo = bisect_left(photo_times, clip_start - PAIR_WINDOW_S)
        hi = bisect_right(photo_times, min(clip_start + PAIR_WINDOW_S, v.taken_at))
        for p in photos[lo:hi]:
            if p.message_id not in used and _labels_match(p.label, v.label):
                match = p  # terus maju: yang terakhir lolos adalah yang terdekat sebelum video
        if match is not None:
            used.add(match.message_id)
            events.append(Event(camera_id, match.taken_at, match.label or v.label, match, v))
        else:
            events.append(Event(camera_id, v.taken_at, v.label, None, v))
    events.extend(Event(camera_id, p.taken_at, p.label, p, None) for p in photos if p.message_id not in used)
    events.sort(key=lambda e: e.at, reverse=True)
    return events


def day_bounds(day: date, tz: ZoneInfo) -> tuple[float, float]:
    start = datetime.combine(day, time(), tzinfo=tz)
    end = datetime.combine(day + timedelta(days=1), time(), tzinfo=tz)
    return start.timestamp(), end.timestamp()


def events_for_day(camera_id: str, records: list[Record], day: date, tz: ZoneInfo) -> list[Event]:
    start, end = day_bounds(day, tz)
    return [e for e in pair_events(camera_id, records) if start <= e.at < end]
