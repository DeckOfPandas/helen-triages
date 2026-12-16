#!/usr/bin/env python3
"""Refuse a script or inline program that reaches GitHub other than through the wrappers.

The agent token can reach more repositories than this project's: the human
keeps that reach for other projects (TOKEN_ALSO_REACHES). So every way to
GitHub but the wrappers, which reach only GH_REPOS, asks the human first:
settings hold `ask` rules for `gh`, `gh-agent.sh`, `git push` and `curl` or
`wget` to GitHub, and those apply to every part of a chained command. A rule
cannot see inside a file or an inline program, so this hook reads them
(`sh x`, `python3 x`, `python3 -c ...`, `node -e ...`): one that runs gh, the
token, the API or a push is refused, to be run as its own command, where
the rule asks. The kit's wrappers are scripts that do this by design.

Invoked as `python3 <path>` so it needs no execute bit.
"""
from __future__ import annotations

import json
import os
import re
import sys

REACHES = re.compile(
    r"(?:^|[\s;&|(`'\"])gh\s+(?!--version\b)[a-z]"       # gh <subcommand>
    r"|[\"']gh[\"']\s*,"                                  # ["gh", "api", ...] in a program
    r"|gh-agent\.sh"
    r"|api\.github\.com"
    r"|\bgit\b[^\n;&|]*\spush\b"
    r"|\b(?:AGENT_GH_TOKEN|GH_TOKEN|GITHUB_TOKEN)\b"
)
WRAPPERS = {
    "scripts/gh-agent.sh", "scripts/gh-read.sh", "scripts/gh-write.sh", "scripts/git-push-agent.sh",
    "scripts/git-fetch-agent.sh", "scripts/git-clone-agent.sh", "scripts/git-fetch-main.sh",
    "scripts/git-credential-agent-token.sh", "scripts/main-ci-status.sh",
    "scripts/github-public-status.sh", "scripts/github-token-check.sh", "scripts/github_token_check.py",
    "scripts/check-link.sh",
}
SEGMENT_SPLIT = re.compile(r"&&|\|\||[|;&\n]|\$\(|`|\)")
PREFIXES = {"env", "command", "exec", "nice", "time", "nohup"}
INTERPRETERS = {"sh", "bash", "dash", "zsh", "python3", "python", "node", "perl", "ruby"}
INLINE_FLAG = {"sh": "-c", "bash": "-c", "dash": "-c", "zsh": "-c", "python3": "-c", "python": "-c",
               "node": "-e", "perl": "-e", "ruby": "-e"}


def _read_within_project(path: str) -> str | None:
    project_dir = os.path.abspath(os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd())
    full = os.path.abspath(os.path.join(project_dir, path.strip("\"'")))
    if os.path.commonpath([project_dir, full]) != project_dir:
        return None
    try:
        with open(full, "r", errors="replace") as handle:
            return handle.read()
    except OSError:
        return None


def reaching_program(command: str) -> str | None:
    """The script, or "an inline program", that reaches GitHub, if any."""
    for segment in SEGMENT_SPLIT.split(command):
        words = segment.split()
        while words and (words[0] in PREFIXES or re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0])):
            words = words[1:]
        if not words or words[0].rsplit("/", 1)[-1] not in INTERPRETERS:
            continue
        name = words[0].rsplit("/", 1)[-1]
        if INLINE_FLAG[name] in words:
            # The code runs to the command's end: a `;` inside its quotes splits a segment.
            code = command[command.index(segment):].split(INLINE_FLAG[name], 1)[1]
            if REACHES.search(code):
                return "an inline program"
            continue
        target = next((w for w in words[1:] if not w.startswith("-")), None)
        if not target or os.path.normpath(target.strip("\"'")) in WRAPPERS:
            continue
        content = _read_within_project(target)
        if content is not None and REACHES.search(content):
            return f"`{target}`"
    return None


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        return 0
    command = (payload.get("tool_input") or {}).get("command") or ""
    where = reaching_program(command) if command.strip() else None
    if where is None:
        return 0
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": (
            f"BLOCKED: {where} reaches GitHub (gh, the token, the API or a push) other "
            "than through the scripts/ wrappers. The token reaches repositories beyond "
            "this project's, so such a call must ask the human, and a rule cannot see "
            "inside a program.\n\nWHAT TO DO NOW: use a wrapper (gh-read.sh, gh-write.sh, "
            "git-push-agent.sh ...), or run the GitHub call as its own command, where "
            "the ask rule shows it to the human."
        ),
    }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
