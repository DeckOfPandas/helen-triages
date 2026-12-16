"""github-token-check.sh and github_token_check.py: what makes a token safe,
judged from GitHub's answers, served here by a fake gh-agent.sh."""
from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CHECK = ROOT / "scripts" / "github_token_check.py"
NOW = datetime.now(timezone.utc)

FAKE = """#!/bin/sh
# A fake gh-agent.sh: `api -i --method GET <endpoint>` answers from answers.json.
exec python3 "$(dirname "$0")/fake.py" "$@"
"""
FAKE_PY = """import json, sys
from pathlib import Path
answers = json.loads((Path(__file__).parent / "answers.json").read_text())
endpoint = sys.argv[-1]
status, headers, body = answers.get(endpoint, [404, {}, {"message": "Not Found"}])
print(f"HTTP/2.0 {status} X")
for key, value in headers.items():
    print(f"{key}: {value}")
print()
print(json.dumps(body))
sys.exit(0 if status == 200 else 1)
"""


def expiry(days: int) -> str:
    return (NOW + timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S UTC")


def safe_answers() -> dict:
    return {
        "user": [200, {"github-authentication-token-expiration": expiry(90)}, {"login": "Agent-Bot"}],
        "user/repos?per_page=100": [200, {}, [{"full_name": "o/site"}, {"full_name": "o/kit"}]],
        "repos/o/site": [200, {}, {}],
        "repos/o/kit": [200, {}, {}],
    }


def run(tmp_path: Path, answers: dict, also: str = "") -> tuple[subprocess.CompletedProcess, Path]:
    (tmp_path / "gh-agent.sh").write_text(FAKE)
    (tmp_path / "fake.py").write_text(FAKE_PY)
    (tmp_path / "answers.json").write_text(json.dumps(answers))
    record = tmp_path / "git" / "claude-kit" / "token-check.json"
    done = subprocess.run([sys.executable, str(CHECK), str(tmp_path / "gh-agent.sh"), "o", "agent-bot",
                           str(record), also, "site", "kit"], capture_output=True, text=True, timeout=60)
    return done, record


def classic_with_others(answers: dict) -> dict:
    answers["user"][1]["x-oauth-scopes"] = "repo"
    answers["user/repos?per_page=100"][2] += [{"full_name": "o/wip"}, {"full_name": "o/notes"}]
    answers["repos/o/site/actions/secrets"] = [200, {}, {}]
    return answers


def test_accepted_repos_make_a_classic_token_and_its_secret_names_safe(tmp_path):
    done, _ = run(tmp_path, classic_with_others(safe_answers()), also="wip notes")
    assert done.returncode == 0, done.stdout
    assert "classic (scopes: repo), accepted" in done.stdout
    assert "accepted (TOKEN_ALSO_REACHES): o/notes, o/wip" in done.stdout
    assert "Actions secret names on site" in done.stdout
    assert "admin settings, and the account's keys and emails: none readable" in done.stdout


def test_a_repo_not_accepted_is_still_a_problem(tmp_path):
    done, _ = run(tmp_path, classic_with_others(safe_answers()), also="wip")
    assert done.returncode == 1 and "beyond the configured and accepted ones: o/notes" in done.stdout


def test_accepting_repos_never_excuses_admin_reach(tmp_path):
    answers = classic_with_others(safe_answers())
    answers["repos/o/kit/keys"] = [200, {}, []]
    done, _ = run(tmp_path, answers, also="wip notes")
    assert done.returncode == 1 and "Administration access (deploy keys) on kit" in done.stdout


def test_a_narrow_fine_grained_expiring_token_is_safe_and_recorded(tmp_path):
    done, record = run(tmp_path, safe_answers())
    assert done.returncode == 0, done.stdout
    assert "github token: safe" in done.stdout and "type: fine-grained" in done.stdout
    saved = json.loads(record.read_text())
    assert saved["problems"] == [] and datetime.fromisoformat(saved["checked"]) <= datetime.now(timezone.utc)


@pytest.mark.parametrize("change, problem", [
    (lambda a: a["user"][1].update({"x-oauth-scopes": "repo"}), "classic token"),
    (lambda a: a["user"][1].pop("github-authentication-token-expiration"), "never expires"),
    (lambda a: a["user"][1].update({"github-authentication-token-expiration": expiry(3)}), "renew it"),
    (lambda a: a["user/repos?per_page=100"][2].append({"full_name": "o/private"}), "beyond the configured"),
    (lambda a: a.update({"repos/o/site/actions/secrets": [200, {}, {}]}), "Secrets access on site"),
    (lambda a: a.update({"repos/o/kit/hooks": [200, {}, []]}), "Webhooks access on kit"),
    (lambda a: a.update({"user/keys": [200, {}, []]}), "SSH keys"),
    (lambda a: a.pop("repos/o/kit"), "cannot read o/kit"),
    (lambda a: a["user"][2].update({"login": "someone-else"}), "not GH_AGENT_USER"),
])
def test_each_way_a_token_is_too_broad_is_a_problem(tmp_path, change, problem):
    answers = safe_answers()
    change(answers)
    done, record = run(tmp_path, answers)
    assert done.returncode == 1, done.stdout
    assert problem in done.stdout, done.stdout
    assert any(problem in p for p in json.loads(record.read_text())["problems"])


def test_a_refused_token_is_a_problem(tmp_path):
    done, _ = run(tmp_path, {"user": [401, {}, {"message": "Bad credentials"}]})
    assert done.returncode == 1 and "refused (HTTP 401)" in done.stdout


def test_no_answer_at_all_is_not_checked(tmp_path):
    (tmp_path / "gh-agent.sh").write_text("#!/bin/sh\nexit 1\n")
    done = subprocess.run([sys.executable, str(CHECK), str(tmp_path / "gh-agent.sh"), "o", "bot",
                           str(tmp_path / "record.json"), "", "site"], capture_output=True, text=True, timeout=60)
    assert done.returncode == 2 and "NOT CHECKED" in done.stdout
    assert not (tmp_path / "record.json").exists()
