#!/usr/bin/env python3
"""Deploy Pantau RT otomatis dari server rumah, tanpa membuka pintu masuk apa pun.

Dijalankan systemd timer. Tiap putaran: ambil commit terbaru di branch, cek apakah workflow CI
untuk commit itu sudah lulus, lalu minta Dokploy (localhost) men-deploy ulang. Hanya pustaka bawaan
Python, supaya tidak perlu memasang apa pun di server. Lihat docs/ci-cd.md.

Bila GITHUB_TOKEN diisi, tiap deploy juga dicatat sebagai GitHub Deployment (environment production)
dan statusnya diikuti dari Dokploy sampai selesai, supaya halaman repo menunjukkan hasil deploy asli.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Mapping

GITHUB_API = "https://api.github.com"
# Commit tanpa run CI sama sekali (misalnya [skip ci]) dilewati setelah selama ini.
NO_RUN_GRACE = timedelta(minutes=30)
ENVIRONMENT = "production"
# Dokploy baru mengganti composeStatus setelah antrean memulai deploy; status "done"/"error" yang
# terlihat sebelum itu milik deploy sebelumnya. Lewat dari ini, hasil yang terlihat dianggap milik deploy baru.
SETTLE = timedelta(minutes=10)
STUCK = timedelta(minutes=60)

Http = Callable[[str, str, dict[str, str], "bytes | None"], tuple[int, Any]]


class PollError(Exception):
    pass


@dataclass
class Config:
    repo: str
    branch: str
    workflow: str
    dokploy_url: str
    api_key: str
    compose_id: str
    github_token: str | None
    site_url: str | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> Config:
        missing = [k for k in ("PANTAU_REPO", "DOKPLOY_API_KEY", "DOKPLOY_COMPOSE_ID") if not env.get(k, "").strip()]
        if missing:
            raise PollError(f"Konfigurasi belum lengkap: {', '.join(missing)} (lihat /etc/pantau-deploy.env)")
        return cls(
            repo=env["PANTAU_REPO"].strip(),
            branch=env.get("PANTAU_BRANCH", "").strip() or "main",
            workflow=env.get("PANTAU_WORKFLOW", "").strip() or "ci-cd.yml",
            dokploy_url=(env.get("DOKPLOY_URL", "").strip() or "http://localhost:3000").rstrip("/"),
            api_key=env["DOKPLOY_API_KEY"].strip(),
            compose_id=env["DOKPLOY_COMPOSE_ID"].strip(),
            github_token=env.get("GITHUB_TOKEN", "").strip() or None,
            site_url=env.get("PANTAU_URL", "").strip().rstrip("/") or None,
        )


def _detail(data: Any) -> str:
    return data.get("message", "") if isinstance(data, dict) else ""


def _github(cfg: Config, http: Http, path: str, body: dict[str, Any] | None = None) -> Any:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "pantau-deploy-poll"}
    if cfg.github_token:
        headers["Authorization"] = f"Bearer {cfg.github_token}"
    method = "GET" if body is None else "POST"
    if body is not None:
        headers["Content-Type"] = "application/json"
    status, data = http(method, f"{GITHUB_API}{path}", headers, None if body is None else json.dumps(body).encode())
    if not (status == 200 or (body is not None and 200 <= status < 300)):
        raise PollError(f"GitHub menjawab HTTP {status} {_detail(data)}".strip())
    return data


def _set_status(cfg: Config, http: Http, dep_id: int, state: str, description: str) -> None:
    body: dict[str, Any] = {"state": state, "description": description}
    if state == "success" and cfg.site_url:
        body["environment_url"] = cfg.site_url
    _github(cfg, http, f"/repos/{cfg.repo}/deployments/{dep_id}/statuses", body)


def _open_report(cfg: Config, http: Http, state: dict[str, Any], sha: str, now: datetime) -> tuple[str, dict[str, Any]]:
    """Catat deploy yang baru diminta di GitHub. Gagal melapor tidak membatalkan deploy."""
    try:
        old = state.get("report")
        if old:
            _set_status(cfg, http, old["id"], "inactive", f"Digantikan {sha[:7]}")
        dep = _github(cfg, http, f"/repos/{cfg.repo}/deployments", {
            "ref": sha, "environment": ENVIRONMENT, "auto_merge": False, "required_contexts": [],
            "production_environment": True, "description": "Deploy lewat Dokploy di server rumah",
        })
        _set_status(cfg, http, dep["id"], "in_progress", "Dokploy sedang men-deploy")
    except PollError as e:
        return f"; laporan ke GitHub gagal: {e}", {k: v for k, v in state.items() if k != "report"}
    return "", {**state, "report": {"sha": sha, "id": dep["id"], "at": now.isoformat(), "running": False}}


def _follow_report(cfg: Config, http: Http, state: dict[str, Any], now: datetime) -> tuple[str, dict[str, Any]]:
    """Ikuti deploy yang sedang dilaporkan sampai Dokploy selesai, lalu tutup laporannya di GitHub."""
    report = state["report"]
    short = report["sha"][:7]
    status, data = http("GET", f"{cfg.dokploy_url}/api/compose.one?composeId={cfg.compose_id}", {"x-api-key": cfg.api_key}, None)
    if status != 200 or not isinstance(data, dict):
        return f"status deploy {short} di Dokploy belum terbaca (HTTP {status})", state
    compose_status = data.get("composeStatus")
    age = now - datetime.fromisoformat(report["at"])
    if compose_status in ("done", "error") and (report["running"] or age > SETTLE):
        ok = compose_status == "done"
        outcome, note = ("success", "Deploy selesai") if ok else ("failure", "Deploy gagal di Dokploy")
    elif age > STUCK:
        outcome, note = "error", "Status deploy tidak jelas setelah 60 menit"
    else:
        if compose_status == "running" and not report["running"]:
            return f"deploy {short} sedang berjalan di Dokploy", {**state, "report": {**report, "running": True}}
        return f"deploy {short} masih ditunggu", state
    try:
        _set_status(cfg, http, report["id"], outcome, note)
    except PollError as e:
        return f"deploy {short}: {note.lower()}, tapi laporan ke GitHub gagal: {e}", state
    return f"deploy {short}: {note.lower()}", {k: v for k, v in state.items() if k != "report"}


def poll_once(cfg: Config, http: Http, state: dict[str, Any], now: datetime) -> tuple[str, dict[str, Any]]:
    """Satu putaran. Mengembalikan pesan log dan state baru; state tidak berubah bila deploy gagal."""
    prefix = ""
    if cfg.github_token and state.get("report"):
        note, state = _follow_report(cfg, http, state, now)
        prefix = f"{note}; "
    message, state = _poll_commit(cfg, http, state, now)
    return prefix + message, state


def _poll_commit(cfg: Config, http: Http, state: dict[str, Any], now: datetime) -> tuple[str, dict[str, Any]]:
    head = _github(cfg, http, f"/repos/{cfg.repo}/commits/{cfg.branch}")
    sha = head["sha"]
    short = sha[:7]
    if sha in (state.get("deployed"), state.get("skipped")):
        return f"{short} sudah ditangani, tidak ada yang baru", state

    runs = _github(
        cfg, http,
        f"/repos/{cfg.repo}/actions/workflows/{cfg.workflow}/runs?head_sha={sha}&branch={cfg.branch}&event=push&per_page=10",
    )["workflow_runs"]
    if any(r.get("conclusion") == "success" for r in runs):
        status, data = http(
            "POST", f"{cfg.dokploy_url}/api/compose.deploy",
            {"x-api-key": cfg.api_key, "Content-Type": "application/json"},
            json.dumps({"composeId": cfg.compose_id}).encode(),
        )
        if not 200 <= status < 300:
            raise PollError(f"Dokploy menolak deploy {short}: HTTP {status} {_detail(data)}".strip())
        new = {k: v for k, v in state.items() if k != "skipped"}
        new["deployed"] = sha
        note = ""
        if cfg.github_token:
            note, new = _open_report(cfg, http, new, sha, now)
        return f"{short} lulus tes, deploy diminta ke Dokploy{note}", new

    if any(r.get("status") != "completed" for r in runs):
        return f"{short} masih dites, menunggu", state

    if runs:
        return f"{short} gagal tes, tidak di-deploy", {**state, "skipped": sha}

    committed = datetime.fromisoformat(head["commit"]["committer"]["date"].replace("Z", "+00:00"))
    if now - committed > NO_RUN_GRACE:
        return f"{short} tidak punya run CI, dilewati", {**state, "skipped": sha}
    return f"{short} belum punya run CI, menunggu", state


def urllib_http(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, Any]:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            status, raw = res.status, res.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    except (urllib.error.URLError, TimeoutError) as e:
        raise PollError(f"Tidak bisa menghubungi {url.split('?')[0]}: {e}") from None
    try:
        return status, json.loads(raw or b"null")
    except ValueError:
        return status, raw.decode(errors="replace")[:200]


def main(argv: list[str], env: Mapping[str, str], http: Http = urllib_http, now: Callable[[], datetime] | None = None) -> int:
    clock = now or (lambda: datetime.now(timezone.utc))
    state_file = Path(env.get("STATE_DIRECTORY", "/var/lib/pantau-deploy")) / "state.json"
    try:
        cfg = Config.from_env(env)
        state = json.loads(state_file.read_text()) if state_file.is_file() else {}
        if "--init" in argv:
            sha = _github(cfg, http, f"/repos/{cfg.repo}/commits/{cfg.branch}")["sha"]
            message, new = f"{sha[:7]} dicatat sebagai versi yang sedang jalan", {"deployed": sha}
        else:
            message, new = poll_once(cfg, http, state, clock())
    except PollError as e:
        print(f"GAGAL: {e}", flush=True)
        return 2 if "Konfigurasi" in str(e) else 1
    if new != state:
        state_file.parent.mkdir(parents=True, exist_ok=True)
        tmp = state_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(new))
        tmp.replace(state_file)
    print(message, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
