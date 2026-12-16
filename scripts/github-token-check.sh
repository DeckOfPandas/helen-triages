#!/bin/sh
# Is the agent account's GitHub token as narrow as it should be? Fine-grained,
# expiring, reaching only the configured repos, and unable to read admin
# settings, secrets or the account's keys: what it cannot read, it cannot
# change. Reads only, through gh-agent.sh with GET; never prints the token.
#
# USAGE:  sh scripts/github-token-check.sh
#
# The verdict is recorded in the clone's git directory, shared by its
# worktrees (.git/claude-kit/token-check.json), and session-ground-truth.py
# shows it at every session start, asking for a new check when there is none
# or it is old. scripts/github_token_check.py does the asking and judging;
# TOKEN_ALSO_REACHES in the config names the other repos the token may reach.
# Exits 0 when safe, 1 on problems, 2 when it could not check.
set -eu

WRAPPER=github-token-check.sh
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/_github_conf.sh"
load_conf

[ "$#" -eq 0 ] || refuse "usage: sh scripts/github-token-check.sh"
common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)"

# shellcheck disable=SC2086
run_or_print python3 "$here/github_token_check.py" "$here/gh-agent.sh" "$GH_OWNER" \
  "$GH_AGENT_USER" "$common/claude-kit/token-check.json" "$TOKEN_ALSO_REACHES" $GH_REPOS
