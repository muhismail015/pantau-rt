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
