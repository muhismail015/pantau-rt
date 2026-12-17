"""Cek codec, resolusi, dan sub-stream kamera.

Pemakaian: python -m pantau.probe --env ../.env
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

import av

from pantau.cameras import mask_rtsp, scrub_rtsp
from pantau.seed import cameras_from_env

_SUB_GUESSES = [
    (re.compile(r"subtype=0\b"), "subtype=1"),
    (re.compile(r"/Streaming/Channels/(\d+)01\b"), r"/Streaming/Channels/\g<1>02"),
    (re.compile(r"/onvif1\b"), "/onvif2"),
]


@dataclass
class ProbeResult:
    ok: bool
    codec: str | None = None
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    error: str | None = None


def guess_sub_urls(main_url: str) -> list[str]:
    guesses = []
    for pattern, repl in _SUB_GUESSES:
        if pattern.search(main_url):
            guesses.append(pattern.sub(repl, main_url, count=1))
    return guesses


def probe_url(url: str, timeout_s: float = 8.0) -> ProbeResult:
    try:
        with av.open(url, options={"rtsp_transport": "tcp"}, timeout=timeout_s) as c:
            if not c.streams.video:
                return ProbeResult(ok=False, error="tidak ada stream video")
            s = c.streams.video[0]
            ctx = s.codec_context
            fps = float(s.average_rate) if s.average_rate else None
            return ProbeResult(ok=True, codec=ctx.name, width=ctx.width, height=ctx.height, fps=fps)
    except Exception as e:  # noqa: BLE001 - semua kegagalan dilaporkan sebagai hasil
        return ProbeResult(ok=False, error=scrub_rtsp(f"{type(e).__name__}: {e}"))


def read_env_file(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip()
    return env


def _row(cam_id: str, label: str, url: str, r: ProbeResult) -> str:
    if r.ok:
        fps = f"{r.fps:.0f}fps" if r.fps else "?fps"
        info = f"OK    {r.codec:<6} {r.width}x{r.height} {fps}"
    else:
        info = f"GAGAL {r.error}"
    return f"{cam_id:<15} {label:<10} {info}\n{'':<26}{mask_rtsp(url)}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Cek codec dan sub-stream kamera")
    ap.add_argument("--env", type=Path, default=Path("../.env"))
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--only", help="hanya ID kamera ini")
    args = ap.parse_args(argv)

    for cam in cameras_from_env(read_env_file(args.env)):
        if args.only and cam.id != args.only:
            continue
        targets = [("main", cam.main_url)]
        if cam.sub_url:
            targets.append(("sub", cam.sub_url))
        else:
            targets += [("sub?", u) for u in guess_sub_urls(cam.main_url)]
        for label, url in targets:
            print(_row(cam.id, label, url, probe_url(url, args.timeout)), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
