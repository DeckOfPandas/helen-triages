#!/usr/bin/env python3
"""Refuse any tool call that would read Claude's login or another secret.

Protected, from Read, Edit, Write, NotebookEdit, Grep, Glob and Bash alike:
  1. Claude's config folder ($CLAUDE_CONFIG_DIR, else ~/.claude) and
     ~/.claude.json: the login, and shell snapshots of the environment. Its
     projects/ folder (memory and transcripts) stays open.
  2. `.env` and `.env.*` files, and `.claude/settings.local.json`, anywhere.
  3. A process's environment, /proc/<pid>/environ, which holds the token.
  4. A sweep that would take 1 in: Grep or Glob rooted above it, or a
     recursive grep, rg, find, tar, cp, ls or du on `/`, `~` and the like.
Bash is matched on its words, so this stops mistakes, not an adversary: the
container is the boundary. Invoked as `python3 <path>`: no execute bit.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import sys

ENV_FILE = re.compile(r"^\.env(\..+)?$")
PROC_ENVIRON = re.compile(r"/proc/[^\s/]+/environ")
SEGMENT_SPLIT = re.compile(r"[|;&]+|\$\(|\)|`")
ALWAYS_RECURSIVE = {"find", "rg", "tar", "zip", "rsync", "du", "tree"}
RECURSIVE_WITH_FLAG = {"grep": "rR", "egrep": "rR", "fgrep": "rR", "cp": "rRa", "ls": "R", "scp": "r"}
RECURSIVE_LONG = {"--recursive", "--dereference-recursive", "--archive"}


def _real(path: str) -> str:
    """Absolute and symlink-free, with ~, $HOME and $CLAUDE_CONFIG_DIR expanded."""
    return os.path.realpath(os.path.expandvars(os.path.expanduser(path)))


def _config_dirs() -> list[str]:
    dirs = {_real(os.environ.get("CLAUDE_CONFIG_DIR") or "~/.claude"), _real("~/.claude")}
    return sorted(dirs)


def _under(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder.rstrip("/") + "/")


def protected(path: str, cwd: str) -> bool:
    """True when `path` (absolute, relative to cwd, or ~) names a secret."""
    full = _real(os.path.join(cwd, os.path.expandvars(os.path.expanduser(path))))
    for folder in _config_dirs():
        if _under(full, folder) and not _under(full, os.path.join(folder, "projects")):
            return True
    if full == _real("~/.claude.json") or PROC_ENVIRON.fullmatch(full):
        return True
    name = os.path.basename(full)
    return bool(ENV_FILE.match(name)) or full.endswith("/.claude/settings.local.json")


def contains_secrets(path: str, cwd: str) -> bool:
    """True when a recursive walk from `path` would reach the config folder."""
    full = _real(os.path.join(cwd, os.path.expandvars(os.path.expanduser(path))))
    return any(_under(folder, full) for folder in _config_dirs())


def _words(segment: str) -> list[str]:
    try:
        return shlex.split(segment, posix=True)
    except ValueError:
        return segment.split()


def _recursive(words: list[str]) -> bool:
    command = words[0].rsplit("/", 1)[-1]
    if command in ALWAYS_RECURSIVE:
        return True
    letters = RECURSIVE_WITH_FLAG.get(command)
    if not letters:
        return False
    for word in words[1:]:
        if word in RECURSIVE_LONG:
            return True
        if re.fullmatch(r"-[A-Za-z]+", word) and any(c in word for c in letters):
            return True
    return False


def bash_reason(command: str, cwd: str) -> str | None:
    if PROC_ENVIRON.search(command):
        return "a process's environment"
    for segment in SEGMENT_SPLIT.split(command):
        words = [w for w in _words(segment) if w not in ("<", ">", ">>", "2>", "&>")]
        if not words:
            continue
        sweep = _recursive(words)
        for word in words[1:]:
            for part in [word, *word.split("=")[1:]]:
                part = part.lstrip("<>")
                if not part or part.startswith("-") and "=" not in part:
                    continue
                if protected(part.replace("*", "x"), cwd):
                    return f"`{part}`"
                wild = re.split(r"[*?\[{]", part, maxsplit=1)
                if len(wild) > 1 and contains_secrets(os.path.dirname(wild[0]) or ".", cwd):
                    return f"a wildcard, `{part}`, that could match Claude's config folder"
                if sweep and ("/" in part or part[0] in "~$") and contains_secrets(part, cwd):
                    return f"a recursive walk of `{part}`, which holds Claude's config folder"
    return None


def tool_reason(tool: str, given: dict, cwd: str) -> str | None:
    if tool == "Bash":
        return bash_reason(given.get("command") or "", cwd)
    for key in ("file_path", "notebook_path"):
        if given.get(key) and protected(given[key], cwd):
            return f"`{given[key]}`"
    if tool in ("Grep", "Glob"):
        for key in ("path", "pattern" if tool == "Glob" else "glob"):
            value = given.get(key)
            if not value or (key != "path" and not value.startswith(("/", "~"))):
                continue
            root = re.split(r"[*?\[{]", value, maxsplit=1)[0] or "/"
            if protected(root, cwd) or contains_secrets(root, cwd):
                return f"a search of `{value}`, which reaches Claude's config folder"
    return None


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        return 0
    try:
        reason = tool_reason(payload.get("tool_name") or "", payload.get("tool_input") or {},
                             payload.get("cwd") or os.getcwd())
    except Exception:
        return 0                                  # a guard must not break itself
    if not reason:
        return 0
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": (
                f"BLOCKED: this would read {reason}. Claude's login and config, "
                "`.env` files, `.claude/settings.local.json` and process "
                "environments stay unread. Memory and transcripts under the "
                "config folder's projects/ are fine; to search, name a folder "
                "that doesn't contain the config folder."
            ),
        }
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())
