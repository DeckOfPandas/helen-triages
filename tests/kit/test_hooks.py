"""The .claude/hooks guards: what each refuses and what it lets through."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from .conftest import denied, run_hook


@pytest.fixture
def hooks(kit_root: Path) -> Path:
    return kit_root / ".claude" / "hooks"


def git(cwd: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "main")
    return tmp_path


# --- guard-main-branch --------------------------------------------------------------

@pytest.mark.parametrize("command", ["git commit -m x", "git -c a=b commit -F tmp/m", "git merge feat"])
def test_commit_on_main_is_refused(hooks, repo, command):
    assert denied(run_hook(hooks / "guard-main-branch.py", command, repo))


@pytest.mark.parametrize("command", ["git status", "git push x", 'echo "git commit"', "git log",
                                     "git merge-base --is-ancestor origin/main HEAD", "git merge-tree a b",
                                     "git commit-tree HEAD^{tree} -m x"])
def test_other_commands_on_main_pass(hooks, repo, command):
    assert not denied(run_hook(hooks / "guard-main-branch.py", command, repo))


def test_commit_on_a_branch_passes(hooks, repo):
    git(repo, "checkout", "-q", "-b", "feat")
    assert not denied(run_hook(hooks / "guard-main-branch.py", "git commit -m x", repo))


def test_commit_aimed_at_a_nested_repo_on_main(hooks, repo):
    git(repo, "checkout", "-q", "-b", "feat")
    nested = repo / "nested"
    nested.mkdir()
    git(nested, "init", "-q", "-b", "main")
    assert denied(run_hook(hooks / "guard-main-branch.py", "git -C nested commit -m x", repo))


# --- guard-destructive-git -------------------------------------------------------------

DESTRUCTIVE = ["git reset --hard", "git checkout -- a.txt", "git checkout .", "git clean -fd",
               "git restore a.txt", "git checkout a.txt"]


@pytest.mark.parametrize("command", DESTRUCTIVE)
def test_destructive_on_dirty_tree_is_refused(hooks, repo, command):
    (repo / "a.txt").write_text("work")
    assert denied(run_hook(hooks / "guard-destructive-git.py", command, repo))


@pytest.mark.parametrize("command", DESTRUCTIVE[:4])
def test_destructive_on_clean_tree_passes(hooks, repo, command):
    assert not denied(run_hook(hooks / "guard-destructive-git.py", command, repo))


@pytest.mark.parametrize("command", ["git restore --staged a.txt", "git stash -u", 'git commit -m "git reset --hard"'])
def test_safe_forms_pass_on_dirty_tree(hooks, repo, command):
    (repo / "a.txt").write_text("work")
    assert not denied(run_hook(hooks / "guard-destructive-git.py", command, repo))


def test_stash_drop_with_no_stashes_passes(hooks, repo):
    assert not denied(run_hook(hooks / "guard-destructive-git.py", "git stash drop", repo))


def stash_something(repo: Path) -> None:
    (repo / "a.txt").write_text("one")
    git(repo, "add", "a.txt")
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "one")
    (repo / "a.txt").write_text("two")
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "stash", "push", "-q", "-m", "kept")


@pytest.mark.parametrize("command", ["git stash drop", "git stash clear"])
def test_stash_drop_with_stashes_is_refused(hooks, repo, command):
    stash_something(repo)
    assert denied(run_hook(hooks / "guard-destructive-git.py", command, repo))


def test_stash_drop_asks_the_repo_it_targets(hooks, repo):
    nested = repo / "nested"
    nested.mkdir()
    git(nested, "init", "-q", "-b", "main")
    stash_something(nested)
    guard = hooks / "guard-destructive-git.py"
    assert denied(run_hook(guard, "git -C nested stash drop", repo))
    assert not denied(run_hook(guard, "git stash drop", repo))
    stash_something(repo)
    other = repo / "other"
    other.mkdir()
    git(other, "init", "-q", "-b", "main")
    assert not denied(run_hook(guard, "git -C other stash drop", repo))


# --- guard-token-expansion -------------------------------------------------------------------

@pytest.mark.parametrize("command", [
    "echo $AGENT_GH_TOKEN",
    'echo "${AGENT_GH_TOKEN:+set}"',
    "printf '%s' ${#GH_TOKEN}",
    "ls | echo $MY_SECRET",
    "x=${AGENT_GH_TOKEN:-none}",
    "git clone https://bot:$AGENT_GH_TOKEN@github.com/a/b",
    "sh scripts/gh-read.sh repos/a/b --jq env",
    "printenv",
    "env",
    "env -0",
    "cat /proc/self/environ",
    "grep x ghp_" + "a" * 36,
])
def test_token_exposures_are_refused(hooks, tmp_path, command):
    assert denied(run_hook(hooks / "guard-token-expansion.py", command, tmp_path))


@pytest.mark.parametrize("command", [
    "echo '$AGENT_GH_TOKEN'",
    'GH_TOKEN="$AGENT_GH_TOKEN" gh issue list',
    "env FOO=1 ls",
    "echo $HOME",
    "sh scripts/gh-read.sh repos/a/b --fields state",
    "printf 'a ghp_ token'",
])
def test_harmless_forms_pass(hooks, tmp_path, command):
    assert not denied(run_hook(hooks / "guard-token-expansion.py", command, tmp_path))


def test_token_in_a_script_the_command_runs(hooks, tmp_path):
    (tmp_path / "tmp").mkdir()
    (tmp_path / "tmp" / "x.sh").write_text("git push https://u:${AGENT_GH_TOKEN}@github.com/a/b\n")
    assert denied(run_hook(hooks / "guard-token-expansion.py", "sh tmp/x.sh", tmp_path))


# --- session-ground-truth -----------------------------------------------------------------------

def test_ground_truth_reports_branch(hooks, repo):
    done = subprocess.run(
        ["python3", str(hooks / "session-ground-truth.py")],
        input=json.dumps({"cwd": str(repo)}), capture_output=True, text=True, cwd=repo,
    )
    report = json.loads(done.stdout)["hookSpecificOutput"]["additionalContext"]
    assert "branch: main -- DO NOT COMMIT" in report
    assert "sandbox:" in report and "tree: clean" in report


def _ground_truth(hooks: Path, repo: Path) -> str:
    done = subprocess.run(
        ["python3", str(hooks / "session-ground-truth.py")],
        input=json.dumps({"cwd": str(repo)}), capture_output=True, text=True, cwd=repo,
    )
    return json.loads(done.stdout)["hookSpecificOutput"]["additionalContext"]


def test_ground_truth_names_an_absent_nested_clone_and_how_to_clone_it(hooks, repo):
    (repo / "scripts").mkdir()
    (repo / "scripts" / "github.local.conf").write_text(
        'GH_REPOS="site drafts"\nNESTED_DIRS="_drafts:drafts _scratch"  # second has no repo\n')
    report = _ground_truth(hooks, repo)
    assert "nested: _drafts ABSENT" in report
    assert "sh scripts/git-clone-agent.sh drafts _drafts" in report
    assert "_scratch" not in report


def test_ground_truth_names_an_absent_clone_inside_a_clone(hooks, repo):
    (repo / "scripts").mkdir()
    (repo / "scripts" / "github.local.conf").write_text(
        'GH_REPOS="site drafts"\nNESTED_DIRS="site:site site/_drafts:drafts"\n')
    (repo / "site").mkdir()
    git(repo / "site", "init", "-q")
    report = _ground_truth(hooks, repo)
    assert "nested: site/_drafts ABSENT" in report
    assert "sh scripts/git-clone-agent.sh drafts site/_drafts" in report


def test_ground_truth_is_quiet_when_every_nested_clone_is_there(hooks, repo):
    (repo / "scripts").mkdir()
    (repo / "scripts" / "github.local.conf").write_text('NESTED_DIRS="_drafts:drafts"\n')
    (repo / "_drafts").mkdir()
    git(repo / "_drafts", "init", "-q")
    assert "nested:" not in _ground_truth(hooks, repo)


def _with_token_check(repo: Path, record: dict | None) -> None:
    (repo / "scripts").mkdir()
    (repo / "scripts" / "github.local.conf").write_text("GH_OWNER=acme\nGH_REPOS=site\n")
    (repo / "scripts" / "github-token-check.sh").write_text("# the check\n")
    if record is not None:
        (repo / ".git" / "claude-kit").mkdir()
        (repo / ".git" / "claude-kit" / "token-check.json").write_text(json.dumps(record))


def _days_ago(days: int) -> str:
    from datetime import datetime, timedelta, timezone
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="seconds")


@pytest.mark.parametrize("record, expected", [
    (None, "github token: NOT CHECKED in this clone -- run `sh scripts/github-token-check.sh` before anything"),
    ({"checked": _days_ago(2), "problems": []}, "github token: safe (checked 2 days ago)"),
    ({"checked": _days_ago(40), "problems": []}, "last checked 40 days ago -- run `sh scripts/github-token-check.sh`"),
    ({"checked": _days_ago(1), "problems": ["a classic token reaches every repository"]},
     "1 PROBLEM(S) found 1 days ago, first: a classic token reaches every repository -- tell the human"),
    ({"checked": "not a date"}, "NOT CHECKED in this clone"),
])
def test_ground_truth_shows_the_token_check_or_orders_one(hooks, repo, record, expected):
    _with_token_check(repo, record)
    assert expected in _ground_truth(hooks, repo)


def test_ground_truth_says_nothing_of_the_token_without_a_github_config(hooks, repo):
    assert "github token" not in _ground_truth(hooks, repo)


# --- guard-permission-change -------------------------------------------------------------

@pytest.mark.parametrize("command", [
    "chmod +x run.sh", "sudo apt-get install x", "ls && chmod 600 f", "cd x; chown me f",
    "find . -name x | xargs chmod +x", "env FOO=1 sudo true", "echo $(sudo id)",
    "git add --chmod=+x run.sh", "git update-index --chmod=+x a", "/bin/chgrp staff f",
    "python3 -c 'import os; os.chmod(\"f\", 0o777)'",
])
def test_permission_changes_are_refused_anywhere_in_a_command(hooks, repo, command):
    assert denied(run_hook(hooks / "guard-permission-change.py", command, repo))


def test_a_script_that_changes_permissions_is_refused(hooks, repo):
    (repo / "tmp").mkdir()
    (repo / "tmp" / "x.sh").write_text("cp a b\nchmod +x b\n")
    (repo / "tmp" / "y.py").write_text("import shutil\nshutil.chown('f', 'me')\n")
    for script in ("sh tmp/x.sh", "python3 tmp/y.py"):
        assert denied(run_hook(hooks / "guard-permission-change.py", script, repo,
                               {"CLAUDE_PROJECT_DIR": str(repo)})), script


@pytest.mark.parametrize("command", [
    "ls -l", 'git commit -m "chmod the script later"', "grep -n chmod notes.md",
    "echo 'sudo is refused here'", "python3 tmp/missing.py", "git status",
])
def test_mentions_and_other_commands_pass_the_permission_guard(hooks, repo, command):
    assert not denied(run_hook(hooks / "guard-permission-change.py", command, repo))


# --- guard-github-reach -------------------------------------------------------------------

@pytest.mark.parametrize("body", [
    "gh api repos/other/private\n", "sh scripts/gh-agent.sh pr list --repo o/x\n",
    "curl https://api.github.com/user\n", "git -C x push origin feat\n",
    "import os\nprint(os.environ['GH_TOKEN'])\n",
])
def test_a_program_reaching_github_is_refused(hooks, repo, body):
    (repo / "tmp").mkdir()
    (repo / "tmp" / "x.sh").write_text(body)
    verdict = run_hook(hooks / "guard-github-reach.py", "sh tmp/x.sh", repo, {"CLAUDE_PROJECT_DIR": str(repo)})
    assert denied(verdict)
    assert "ask rule" in verdict["hookSpecificOutput"]["permissionDecisionReason"]


@pytest.mark.parametrize("command", [
    "python3 -c 'import subprocess; subprocess.run([\"gh\", \"api\", \"user\"])'",
    "bash -c 'git push origin x'",
    "node -e 'fetch(\"https://api.github.com/user\")'",
])
def test_an_inline_program_reaching_github_is_refused(hooks, repo, command):
    assert denied(run_hook(hooks / "guard-github-reach.py", command, repo))


@pytest.mark.parametrize("command", [
    "gh pr list",                                    # the ask rule shows this one to the human
    "sh scripts/gh-read.sh repos/o/r/pulls --fields number",
    "sh scripts/git-push-agent.sh feat:feat",
    "python3 -c 'print(1)'",
    "git push origin feat",
    'git commit -m "explain gh api and git push"',
])
def test_direct_calls_and_the_wrappers_pass_the_github_guard(hooks, repo, command):
    assert not denied(run_hook(hooks / "guard-github-reach.py", command, repo))


def test_a_wrapper_script_itself_passes_the_github_guard(hooks, kit_root):
    assert not denied(run_hook(hooks / "guard-github-reach.py", "sh scripts/gh-write.sh comment site 1 tmp/b.md",
                               kit_root, {"CLAUDE_PROJECT_DIR": str(kit_root)}))


# --- guard-secret-reads ------------------------------------------------------------------------

@pytest.fixture
def secrets(tmp_path: Path) -> dict[str, str]:
    """A config folder and a home, as the container has them."""
    (tmp_path / "config" / "projects" / "-workspace" / "memory").mkdir(parents=True)
    (tmp_path / "home").mkdir()
    return {"CLAUDE_CONFIG_DIR": str(tmp_path / "config"), "HOME": str(tmp_path / "home")}


def run_tool(hook: Path, tool: str, given: dict, root: Path, env: dict[str, str]) -> dict | None:
    """Run from a project beside the config folder, never above it, as in the container."""
    project = root / "project"
    project.mkdir(exist_ok=True)
    done = subprocess.run(
        ["python3", str(hook)], input=json.dumps({"tool_name": tool, "tool_input": given, "cwd": str(project)}),
        capture_output=True, text=True, cwd=project, timeout=30,
        env={"PATH": "/usr/local/bin:/usr/bin:/bin", **env})
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout) if done.stdout.strip() else None


SECRET_PATHS = ["{c}/.credentials.json", "{c}/.claude.json", "{c}/shell-snapshots/s.sh", "{c}",
                "{h}/.claude.json", ".env", "site/.env.production", ".claude/settings.local.json",
                "/proc/self/environ", "{c}/projects/../.credentials.json"]
OPEN_PATHS = ["{c}/projects/-workspace/memory/MEMORY.md", "index.html", ".devcontainer/kit.env",
              "/opt/x", "/workspace/.claude/worktrees/a/index.html", ".claude/settings.json"]


@pytest.mark.parametrize("tool,key", [("Read", "file_path"), ("Edit", "file_path"), ("Write", "file_path"),
                                      ("NotebookEdit", "notebook_path")])
@pytest.mark.parametrize("path", SECRET_PATHS)
def test_file_tools_never_touch_a_secret(hooks, tmp_path, secrets, tool, key, path):
    given = {key: path.format(c=secrets["CLAUDE_CONFIG_DIR"], h=secrets["HOME"])}
    assert denied(run_tool(hooks / "guard-secret-reads.py", tool, given, tmp_path, secrets)), given


@pytest.mark.parametrize("path", OPEN_PATHS)
def test_file_tools_reach_memory_and_the_project(hooks, tmp_path, secrets, path):
    given = {"file_path": path.format(c=secrets["CLAUDE_CONFIG_DIR"])}
    assert not denied(run_tool(hooks / "guard-secret-reads.py", "Read", given, tmp_path, secrets)), given


@pytest.mark.parametrize("command", [
    "cat {c}/.credentials.json", "head -c 99 < {c}/.claude.json", "cat $CLAUDE_CONFIG_DIR/.credentials.json",
    "cat ${{HOME}}/.claude.json", "cp .env tmp/x", "grep TOKEN .env.local", "python3 x.py && cat /proc/1/environ",
    "grep -r token /", "rg secret ~", "find / -name '*.json'", "ls -R $HOME", "tar czf tmp/a.tgz {c}/..",
    "cat {c}/*", "cat {c}/../*/.credentials.json"])
def test_bash_never_reads_a_secret(hooks, tmp_path, secrets, command):
    command = command.format(c=secrets["CLAUDE_CONFIG_DIR"])
    assert denied(run_tool(hooks / "guard-secret-reads.py", "Bash", {"command": command}, tmp_path, secrets)), command


@pytest.mark.parametrize("command", [
    "cat {c}/projects/-workspace/memory/MEMORY.md", "ls $CLAUDE_CONFIG_DIR/projects", "grep -rn x js tests",
    "find . -name '*.png'", "ls /", "cat .devcontainer/kit.env", "ls tmp/shots/*.png", "git status",
    "curl -s -o tmp/x.txt http://localhost:6001/", "grep -n env js/app.js", "node --test 'tests/**/*.test.js'"])
def test_bash_reaches_memory_and_the_project(hooks, tmp_path, secrets, command):
    command = command.format(c=secrets["CLAUDE_CONFIG_DIR"])
    assert not denied(run_tool(hooks / "guard-secret-reads.py", "Bash", {"command": command}, tmp_path, secrets)), command


@pytest.mark.parametrize("tool,given,refused", [
    ("Grep", {"pattern": "x", "path": "/"}, True),
    ("Grep", {"pattern": "x", "path": "{c}"}, True),
    ("Glob", {"pattern": "**/*.json", "path": "{h}/.."}, True),
    ("Glob", {"pattern": "{c}/**"}, True),
    ("Grep", {"pattern": "x", "path": "{c}/projects"}, False),
    ("Grep", {"pattern": "x", "path": "js"}, False),
    ("Grep", {"pattern": "x"}, False),
    ("Glob", {"pattern": "**/*.js"}, False),
])
def test_searches_stay_out_of_the_config_folder(hooks, tmp_path, secrets, tool, given, refused):
    given = {k: v.format(c=secrets["CLAUDE_CONFIG_DIR"], h=secrets["HOME"]) for k, v in given.items()}
    assert denied(run_tool(hooks / "guard-secret-reads.py", tool, given, tmp_path, secrets)) == refused, given


def test_the_secret_guard_also_watches_the_file_tools(kit_root):
    settings = json.loads((kit_root / ".claude" / "kit" / "settings.kit.json").read_text())
    groups = [g for g in settings["hooks"]["PreToolUse"]
              if any("guard-secret-reads.py" in h["command"] for h in g["hooks"])]
    matched = {tool for g in groups for tool in g["matcher"].split("|")}
    assert {"Bash", "Read", "Edit", "Write", "NotebookEdit", "Grep", "Glob"} <= matched
    assert "blockReadsOutsideWorkingDirectories" not in settings["permissions"], \
        "the read block prompts on commands it can't place; this guard replaces it"


# --- wiring ----------------------------------------------------------------------------------

def _bash_hooks(settings):
    return [h for group in settings.get("hooks", {}).get("PreToolUse", [])
            if group["matcher"] == "Bash" for h in group["hooks"]]


def test_every_guard_runs_on_every_bash_command_and_github_asks(kit_root):
    # A project may add its own guard beside the kit's, wired in settings.project.json.
    settings = json.loads((kit_root / ".claude" / "kit" / "settings.kit.json").read_text())
    project_file = kit_root / ".claude" / "settings.project.json"
    project = json.loads(project_file.read_text()) if project_file.exists() else {}
    bash = _bash_hooks(settings) + _bash_hooks(project)
    wired = {h["command"].split("/hooks/")[1].rstrip('"') for h in bash}
    # A hook the kit dropped stays as a placeholder until the next sync (tools/kit/sync.py).
    lock_file = kit_root / ".claude" / "kit" / "kit.lock"
    lock = json.loads(lock_file.read_text()) if lock_file.exists() else {}
    placeholders = {Path(p).name for p in lock.get("placeholders", [])}
    guards = {p.name for p in (kit_root / ".claude" / "hooks").glob("guard-*.py")} - placeholders
    assert guards == wired, "a guard is missing from settings, or settings name a missing one"
    assert not [h for h in bash if "if" in h], "an `if` would skip a guard on some commands"
    asked = set(settings["permissions"]["ask"])
    assert {"Bash(gh *)", "Bash(sh scripts/gh-agent.sh *)", "Bash(git push *)"} <= asked


def test_the_container_turns_prompts_off_and_still_denies_and_asks(kit_root):
    managed = json.loads((kit_root / ".devcontainer" / "managed-settings.json").read_text())
    kit = json.loads((kit_root / ".claude" / "kit" / "settings.kit.json").read_text())
    assert managed["permissions"]["defaultMode"] == "bypassPermissions"
    assert {"Bash(chmod *)", "Bash(chown *)", "Bash(sudo *)"} <= set(managed["permissions"]["deny"])
    assert set(kit["permissions"]["ask"]) <= set(managed["permissions"]["ask"]), \
        "a session started outside the project must ask about GitHub too"
