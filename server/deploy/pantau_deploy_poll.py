#!/usr/bin/env python3
"""Deploy Pantau RT otomatis dari server rumah, tanpa membuka pintu masuk apa pun.

Dijalankan systemd timer. Tiap putaran: ambil commit terbaru di branch, cek apakah workflow CI
untuk commit itu sudah lulus, lalu minta Dokploy (localhost) men-deploy ulang. Hanya pustaka bawaan
Python, supaya tidak perlu memasang apa pun di server. Lihat docs/ci-cd.md.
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
        )


def _github(cfg: Config, http: Http, path: str) -> Any:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "pantau-deploy-poll"}
    if cfg.github_token:
        headers["Authorization"] = f"Bearer {cfg.github_token}"
    status, data = http("GET", f"{GITHUB_API}{path}", headers, None)
    if status != 200:
        detail = data.get("message", "") if isinstance(data, dict) else ""
        raise PollError(f"GitHub menjawab HTTP {status} {detail}".strip())
    return data


def poll_once(cfg: Config, http: Http, state: dict[str, str], now: datetime) -> tuple[str, dict[str, str]]:
    """Satu putaran. Mengembalikan pesan log dan state baru; state tidak berubah bila deploy gagal."""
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
            detail = data.get("message", "") if isinstance(data, dict) else ""
            raise PollError(f"Dokploy menolak deploy {short}: HTTP {status} {detail}".strip())
        new = {k: v for k, v in state.items() if k != "skipped"}
        new["deployed"] = sha
        return f"{short} lulus tes, deploy diminta ke Dokploy", new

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
