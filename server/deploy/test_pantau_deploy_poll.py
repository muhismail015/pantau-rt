import json
from datetime import datetime, timedelta, timezone

import pytest

import pantau_deploy_poll as poll

NOW = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)
CFG = poll.Config(
    repo="pemilik/pantau-rt", branch="main", workflow="ci-cd.yml",
    dokploy_url="http://localhost:3000", api_key="KUNCI-RAHASIA", compose_id="cmp1", github_token=None,
)
COMMIT_URL = "https://api.github.com/repos/pemilik/pantau-rt/commits/main"


def runs_url(sha):
    return f"https://api.github.com/repos/pemilik/pantau-rt/actions/workflows/ci-cd.yml/runs?head_sha={sha}&branch=main&event=push&per_page=10"


class FakeHttp:
    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def __call__(self, method, url, headers, body=None):
        self.calls.append((method, url, headers, body))
        return self.routes[(method, url)]


def commit(sha, age=timedelta(minutes=1)):
    return (200, {"sha": sha, "commit": {"committer": {"date": (NOW - age).isoformat().replace("+00:00", "Z")}}})


def runs(*items):
    return (200, {"workflow_runs": [{"status": s, "conclusion": c} for s, c in items]})


def test_new_commit_that_passed_is_deployed():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
    })
    msg, state = poll.poll_once(CFG, http, {}, NOW)
    method, url, headers, body = http.calls[-1]
    assert (method, url) == ("POST", "http://localhost:3000/api/compose.deploy")
    assert headers["x-api-key"] == "KUNCI-RAHASIA"
    assert json.loads(body) == {"composeId": "cmp1"}
    assert state["deployed"] == "abc"
    assert "abc" in msg and "KUNCI" not in msg


def test_already_deployed_commit_costs_one_request():
    http = FakeHttp({("GET", COMMIT_URL): commit("abc")})
    msg, state = poll.poll_once(CFG, http, {"deployed": "abc"}, NOW)
    assert len(http.calls) == 1
    assert state == {"deployed": "abc"}


def test_running_tests_wait_without_deploying():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("in_progress", None)),
    })
    msg, state = poll.poll_once(CFG, http, {"deployed": "old"}, NOW)
    assert all(m == "GET" for m, *_ in http.calls)
    assert state == {"deployed": "old"}


def test_failed_tests_are_skipped_and_not_rechecked():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("bad"),
        ("GET", runs_url("bad")): runs(("completed", "failure")),
    })
    _, state = poll.poll_once(CFG, http, {"deployed": "old"}, NOW)
    assert state == {"deployed": "old", "skipped": "bad"}
    http.calls.clear()
    poll.poll_once(CFG, http, state, NOW)
    assert len(http.calls) == 1


def test_rerun_that_passes_after_failure_is_deployed():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("bad"),
        ("GET", runs_url("bad")): runs(("completed", "success"), ("completed", "failure")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
    })
    _, state = poll.poll_once(CFG, http, {"deployed": "old"}, NOW)
    assert state["deployed"] == "bad"


def test_commit_without_run_waits_then_is_skipped():
    routes = {("GET", runs_url("abc")): (200, {"workflow_runs": []})}
    young = FakeHttp({**routes, ("GET", COMMIT_URL): commit("abc", timedelta(minutes=5))})
    assert poll.poll_once(CFG, young, {}, NOW)[1] == {}
    old = FakeHttp({**routes, ("GET", COMMIT_URL): commit("abc", timedelta(minutes=45))})
    assert poll.poll_once(CFG, old, {}, NOW)[1] == {"skipped": "abc"}


def test_dokploy_refusal_keeps_state_and_hides_key():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (401, {"message": "Unauthorized"}),
    })
    with pytest.raises(poll.PollError) as e:
        poll.poll_once(CFG, http, {"deployed": "old"}, NOW)
    assert "401" in str(e.value) and "KUNCI" not in str(e.value)


def test_github_token_is_sent_when_configured():
    http = FakeHttp({("GET", COMMIT_URL): commit("abc")})
    poll.poll_once(poll.Config(**{**CFG.__dict__, "github_token": "ghp_x"}), http, {"deployed": "abc"}, NOW)
    assert http.calls[0][2]["Authorization"] == "Bearer ghp_x"
    http.calls.clear()
    poll.poll_once(CFG, http, {"deployed": "abc"}, NOW)
    assert "Authorization" not in http.calls[0][2]


def test_github_error_raises():
    http = FakeHttp({("GET", COMMIT_URL): (403, {"message": "API rate limit exceeded"})})
    with pytest.raises(poll.PollError, match="403"):
        poll.poll_once(CFG, http, {}, NOW)


ENV = {
    "PANTAU_REPO": "pemilik/pantau-rt", "DOKPLOY_API_KEY": "KUNCI-RAHASIA", "DOKPLOY_COMPOSE_ID": "cmp1",
}


def test_main_saves_state_between_runs(tmp_path, monkeypatch, capsys):
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
    })
    env = {**ENV, "STATE_DIRECTORY": str(tmp_path)}
    assert poll.main([], env, http, lambda: NOW) == 0
    assert json.loads((tmp_path / "state.json").read_text())["deployed"] == "abc"
    assert poll.main([], env, http, lambda: NOW) == 0
    assert sum(1 for m, *_ in http.calls if m == "POST") == 1
    assert "KUNCI" not in capsys.readouterr().out


def test_main_init_marks_current_commit_without_deploying(tmp_path):
    http = FakeHttp({("GET", COMMIT_URL): commit("abc")})
    assert poll.main(["--init"], {**ENV, "STATE_DIRECTORY": str(tmp_path)}, http, lambda: NOW) == 0
    assert json.loads((tmp_path / "state.json").read_text()) == {"deployed": "abc"}
    assert all(m == "GET" for m, *_ in http.calls)


def test_main_reports_missing_config(tmp_path, capsys):
    assert poll.main([], {"STATE_DIRECTORY": str(tmp_path)}, FakeHttp({}), lambda: NOW) == 2
    assert "PANTAU_REPO" in capsys.readouterr().out


# --- Laporan deployment ke GitHub (hanya bila GITHUB_TOKEN diisi) ---

TCFG = poll.Config(**{**CFG.__dict__, "github_token": "ghp_RAHASIA", "site_url": "https://pantau.example"})
DEPLOYS_URL = "https://api.github.com/repos/pemilik/pantau-rt/deployments"
COMPOSE_URL = "http://localhost:3000/api/compose.one?composeId=cmp1"


def status_url(dep_id):
    return f"{DEPLOYS_URL}/{dep_id}/statuses"


def posted(http, url):
    return [json.loads(b) for m, u, _, b in http.calls if m == "POST" and u == url]


def test_deploy_without_token_does_not_report():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
    })
    _, state = poll.poll_once(CFG, http, {}, NOW)
    assert "report" not in state
    assert not any(u.startswith(DEPLOYS_URL) for _, u, *_ in http.calls)


def test_deploy_with_token_creates_github_deployment_in_progress():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
        ("POST", DEPLOYS_URL): (201, {"id": 77}),
        ("POST", status_url(77)): (201, {}),
    })
    msg, state = poll.poll_once(TCFG, http, {}, NOW)
    [dep] = posted(http, DEPLOYS_URL)
    assert dep["ref"] == "abc" and dep["environment"] == "production"
    assert dep["required_contexts"] == [] and dep["auto_merge"] is False
    assert posted(http, status_url(77))[0]["state"] == "in_progress"
    assert state["deployed"] == "abc"
    assert state["report"] == {"sha": "abc", "id": 77, "at": NOW.isoformat(), "running": False}
    assert "RAHASIA" not in msg


def test_github_report_failure_does_not_undo_deploy():
    http = FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", runs_url("abc")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
        ("POST", DEPLOYS_URL): (403, {"message": "Resource not accessible by personal access token"}),
    })
    msg, state = poll.poll_once(TCFG, http, {}, NOW)
    assert state["deployed"] == "abc" and "report" not in state
    assert "403" in msg and "RAHASIA" not in msg


def report_state(running=False, age=timedelta(minutes=2)):
    return {"deployed": "abc", "report": {"sha": "abc", "id": 77, "at": (NOW - age).isoformat(), "running": running}}


def following(compose_status, extra=None):
    return FakeHttp({
        ("GET", COMMIT_URL): commit("abc"),
        ("GET", COMPOSE_URL): (200, {"composeStatus": compose_status}),
        ("POST", status_url(77)): (201, {}),
        **(extra or {}),
    })


def test_running_dokploy_deploy_is_remembered():
    http = following("running")
    _, state = poll.poll_once(TCFG, http, report_state(), NOW)
    assert state["report"]["running"] is True
    assert posted(http, status_url(77)) == []
    assert http.calls[[u for _, u, *_ in http.calls].index(COMPOSE_URL)][2]["x-api-key"] == "KUNCI-RAHASIA"


def test_done_after_running_reports_success_with_site_link():
    http = following("done")
    msg, state = poll.poll_once(TCFG, http, report_state(running=True), NOW)
    [st] = posted(http, status_url(77))
    assert st["state"] == "success" and st["environment_url"] == "https://pantau.example"
    assert "report" not in state and state["deployed"] == "abc"
    assert "abc" in msg


def test_error_after_running_reports_failure():
    http = following("error")
    _, state = poll.poll_once(TCFG, http, report_state(running=True), NOW)
    assert posted(http, status_url(77))[0]["state"] == "failure"
    assert "report" not in state


def test_stale_done_right_after_request_is_not_trusted():
    # Dokploy masih menunjukkan status deploy sebelumnya sampai antrean memulai deploy baru.
    http = following("done")
    _, state = poll.poll_once(TCFG, http, report_state(running=False, age=timedelta(minutes=2)), NOW)
    assert posted(http, status_url(77)) == []
    assert state["report"]["running"] is False


def test_done_long_after_request_counts_even_if_running_was_missed():
    http = following("done")
    _, state = poll.poll_once(TCFG, http, report_state(running=False, age=timedelta(minutes=15)), NOW)
    assert posted(http, status_url(77))[0]["state"] == "success"
    assert "report" not in state


def test_deploy_stuck_too_long_is_reported_as_error():
    http = following("running")
    _, state = poll.poll_once(TCFG, http, report_state(running=True, age=timedelta(minutes=90)), NOW)
    assert posted(http, status_url(77))[0]["state"] == "error"
    assert "report" not in state


def test_dokploy_status_unreachable_keeps_following():
    http = following("running", {("GET", COMPOSE_URL): (500, {"message": "boom"})})
    msg, state = poll.poll_once(TCFG, http, report_state(), NOW)
    assert state == report_state()
    assert "500" in msg


def test_new_deploy_replaces_unfinished_report():
    http = FakeHttp({
        ("GET", COMPOSE_URL): (200, {"composeStatus": "running"}),
        ("GET", COMMIT_URL): commit("def"),
        ("GET", runs_url("def")): runs(("completed", "success")),
        ("POST", "http://localhost:3000/api/compose.deploy"): (200, True),
        ("POST", DEPLOYS_URL): (201, {"id": 78}),
        ("POST", status_url(77)): (201, {}),
        ("POST", status_url(78)): (201, {}),
    })
    _, state = poll.poll_once(TCFG, http, report_state(running=True), NOW)
    assert posted(http, status_url(77))[-1]["state"] == "inactive"
    assert state["report"]["id"] == 78 and state["deployed"] == "def"


def test_config_reads_site_url():
    cfg = poll.Config.from_env({**ENV, "PANTAU_URL": "https://pantau.example/ "})
    assert cfg.site_url == "https://pantau.example"
    assert poll.Config.from_env(ENV).site_url is None
