# Hooks

Each hook is one Python file with no imports beyond the standard library. Each is
run as `python3 <path>`, so none needs an execute bit. All are wired in
`.claude/kit/settings.kit.json`, from which `tools/kit/build.py` writes
`.claude/settings.json`.

| Hook | Event | Does |
|---|---|---|
| `session-ground-truth.py` | SessionStart | Reports the checkout, container or host, branch, dirty tree, position against `origin/main`, and how far `.claude/kit/kit.lock` is behind the kit clone in `tmp/kit` (fetching that clone in the background for the next session) |
| `guard-main-branch.py` | PreToolUse Bash | Refuses `git commit` / `git merge` on `main` or `master` |
| `guard-destructive-git.py` | PreToolUse Bash | Refuses `reset --hard`, `checkout --`, `clean -f`, `restore` on a dirty tree; `stash drop/clear` while stashes exist |
| `guard-token-expansion.py` | PreToolUse Bash | Refuses commands that would print a secret, embed one in a URL, or dump the environment |
| `guard-github-burst.py` | PreToolUse Bash | Refuses an issue or PR creation within 2 minutes of the last, or 30 seconds when the one before that came after 10 quiet minutes (GitHub publishes no limit, so it only spaces them out), counted in the Claude config volume across sessions and worktrees; refuses any creation inside a script, since a script can loop; refuses, without counting it, a `gh-write.sh` creation naming its repo as `owner/repo`, which the wrapper would refuse |
| `guard-git-output.py` | PreToolUse Bash | Refuses `--output`, `--no-index`, `--ext-diff` and `--textconv` (and prefixes of them) after `git diff`/`log`/`show`, which the allow list lets run unasked as reads |
| `guard-permission-change.py` | PreToolUse Bash | Refuses `chmod`, `chown`, `chgrp`, `sudo`, `su`, `setfacl` and git's `--chmod` anywhere in a command (every part of a chain, past `env`/`xargs`), and in a script or inline program it runs (`os.chmod`, `shutil.chown` too) |
| `guard-secret-reads.py` | PreToolUse Bash, Read, Edit, Write, NotebookEdit, Grep, Glob | Refuses any path into Claude's config folder but its `projects/` (memory, transcripts), `.env` and `.env.*` files, `.claude/settings.local.json` and `/proc/*/environ`, and a Grep, Glob or recursive command (`grep -r`, `find`, `rg`, `tar`, ...) rooted above the config folder. It replaces the read block, which prompted on every command it could not place |
| `guard-github-reach.py` | PreToolUse Bash | Refuses a script or inline program that runs `gh`, `gh-agent.sh`, `git push`, GitHub's API or a token variable, other than the scripts/ wrappers: settings `ask` rules show such a call to the human, but cannot see inside a program |

Every guard but `session-ground-truth.py` runs on every Bash command, with
prompts off as on: in the container, managed settings turn prompts off, and
these hooks, with settings `deny` and `ask` rules, are what hold. They guard
what the container cannot: the project's own files and history, file
permissions, the token, Claude's login, and repositories beyond the
project's. `guard-secret-reads.py` also runs on the file and search tools.

`tests/kit/test_hooks.py` and `tests/kit/test_github_burst.py` cover what each
refuses and lets through; `test_hooks.py` also that each is wired in, on every
command.

One more hook lives in the image, not here: `.devcontainer/session-place.py`,
wired in `/etc/claude-code/managed-settings.json`. A project's hooks don't run
in a session started inside a nested clone, so it warns there, in every
session in the container, and nothing inside can switch it off.
`tests/kit/test_session_place.py` covers it.
