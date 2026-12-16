#!/usr/bin/env python3
"""Refuse a change of file permissions, ownership or user: never without the human.

A file's mode and owner outlive the container (the project folder is the
host's), and `sudo` can stop the firewall. Settings deny `chmod`, `chown` and
`sudo` as the first word of a command; with prompts off, and with chained
commands and inline programs allowed, this hook is what holds. It looks in:

  - every part of a command split at `;`, `&&`, `||`, `|`, `$(`, backticks and
    newlines, past `env`, `command`, `exec`, `nice`, `time` and `xargs`;
  - git's `--chmod` (`git add --chmod=+x`, `git update-index --chmod`);
  - a script or inline program the command runs (`sh x`, `python3 -c ...`),
    for the same commands and for os.chmod, os.chown and shutil.chown.

Invoked as `python3 <path>` so it needs no execute bit.
"""
from __future__ import annotations

import json
import os
import re
import sys

COMMANDS = {"chmod", "chown", "chgrp", "sudo", "su", "doas", "setfacl", "chattr"}
PREFIXES = {"env", "command", "exec", "nice", "time", "xargs", "nohup", "builtin"}
SEGMENT_SPLIT = re.compile(r"&&|\|\||[|;&\n]|\$\(|`|\)")
GIT_CHMOD = re.compile(r"\bgit\b.*--chmod\b")
IN_CODE = re.compile(r"\b(?:os\.(?:l?chmod|l?chown|fchmod|fchown)|shutil\.chown|fs\.(?:chmod|chown)\w*)\s*\(")
IN_SHELL_TEXT = re.compile(r"(?:^|[\s;&|(`'\"])(?:sudo|chmod|chown|chgrp|setfacl|doas)\s")
SINGLE_QUOTED = re.compile(r"'[^']*'")
QUOTED_HEREDOC = re.compile(r"<<-?\s*(['\"])([A-Za-z_][A-Za-z0-9_]*)\1.*?^\2$", re.DOTALL | re.MULTILINE)
INTERPRETERS = {"sh", "bash", "dash", "zsh", "python3", "python", "node", "perl", "ruby"}
INLINE_FLAG = {"sh": "-c", "bash": "-c", "dash": "-c", "zsh": "-c", "python3": "-c", "python": "-c",
               "node": "-e", "perl": "-e", "ruby": "-e"}


def _first_word(segment: str) -> str | None:
    words = segment.split()
    while words and (words[0] in PREFIXES or re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0])
                     or (words[0].startswith("-") and len(words) > 1)):
        words = words[1:]
    return words[0].rsplit("/", 1)[-1] if words else None


def changed_by_command(command: str) -> str | None:
    """The permission-changing command run directly, if any."""
    text = SINGLE_QUOTED.sub(" ", QUOTED_HEREDOC.sub(" ", command))
    for segment in SEGMENT_SPLIT.split(text):
        word = _first_word(segment)
        if word in COMMANDS:
            return word
    if GIT_CHMOD.search(text):
        return "git --chmod"
    return None


def _programs_run(command: str) -> list[str]:
    """Script files and inline programs the command hands to an interpreter."""
    found = []
    for segment in SEGMENT_SPLIT.split(command):
        words = segment.split()
        while words and (words[0] in PREFIXES or re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0])):
            words = words[1:]
        if not words:
            continue
        name = words[0].rsplit("/", 1)[-1]
        if name not in INTERPRETERS:
            continue
        flag = INLINE_FLAG[name]
        if flag in words:
            found.append(command)               # the code is in the command itself
            continue
        target = next((w for w in words[1:] if not w.startswith("-")), None)
        if target:
            content = _read_within_project(target)
            if content is not None:
                found.append(content)
    return found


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


def changed_by_program(command: str) -> bool:
    return any(IN_CODE.search(code) or IN_SHELL_TEXT.search(code) for code in _programs_run(command))


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        return 0
    command = (payload.get("tool_input") or {}).get("command") or ""
    if not command.strip():
        return 0
    what = changed_by_command(command)
    where = "this command"
    if what is None and changed_by_program(command):
        what, where = "a permission or ownership change", "a program this command runs"
    if what is None:
        return 0
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": (
            f"BLOCKED: {where} runs {what}. A file's mode and owner outlive the "
            "container, and sudo can stop the firewall.\n\nCLAUDE.md: never change "
            "file permissions without asking the human first, every time; a yes to "
            "one is not a yes to the next.\n\nWHAT TO DO NOW: say what you need "
            "changed and why, and let the human run it (`! <command>` in the prompt)."
        ),
    }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
