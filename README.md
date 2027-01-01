# Helen Triages [Food, Cocktails]

[![Build and deploy](https://github.com/DeckOfPandas/helen-triages/actions/workflows/build-and-deploy.yml/badge.svg?branch=main)](https://github.com/DeckOfPandas/helen-triages/actions/workflows/build-and-deploy.yml)

**Red means the live site is not updating.** Tests gate the deploy, so while `main` is failing, nothing merged reaches the site.

About the site: https://deckofpandas.github.io/helen-triages/about/

This Jekyll repo serves two personal decision-support sites: **food** (what shall we cook?) and **cocktails** (what shall we drink?). A GitHub Actions workflow runs the tests, builds, then deploys to Pages.

This public repo holds both the food and cocktails sides, with private repos holding drafts for each.

---

## Initial setup:

1. Set up Claude's GitHub access
   - Create a new GitHub user for Claude so it doesn't act as me / use my SSH keys
   - Add Claude's account as a Collaborator to the three repos
   - Logged in as Claude, create a new personal access token scoped to "repo"
      - Classic token because fine-grained tokens can only target repos owned by their own account or an organisation
      - Blast radius is only the three repos the account was invited to
      - Has the `workflow` scope too, so a workflow change arrives as an ordinary PR
      - Merging is always done by me
   - Set `AGENT_GH_TOKEN` in `.claude/settings.local.json`
      - Note that the token goes under the env key in `settings.local.json` (`run.sh` reads `['env']['AGENT_GH_TOKEN']`), and that file is gitignored
2. Check the three repos out locally
3. Run the container (running bash):
   - `.devcontainer/run.sh`
      - The container comes from the kit (helen-contains-claude-webdev); what goes in it is `.devcontainer/kit.env` (Ruby, Playwright, ports)
      - Builds the image if it doesn't exist yet, and rebuilds it if `.devcontainer/` or `kit.env` has changed since the image was built (see "Rebuilding the image after changes" below)
      - Plenty of packages are pre-installed, including Playwright and its dependencies
      - Bind-mounts the primary checkout at /workspace, even when run from inside a worktree
      - Reads `AGENT_GH_TOKEN` from `settings.local.json` and passes it in as an environment variable
      - Mounts ~/.gitconfig read-only
      - Mounts dotfiles if present, read-only, for quality of life
      - Publishes ports 5000 to 5010 by default, the same number inside and out. `jekyll-local` is 5000, `jekyll-prod` 5001
         - Jekyll isn't in the image anyway -- `bundle install` inside the container puts it in the cache volume
4. Run Claude inside the container, in worktrees
   - `claude --worktree NAME`
5. To get terminal (bash) access to the container while running:
   - `docker exec -it helen-triages-primary bash`

Extra things to remind Claude sometimes:
   - Use REST, not GraphQL
   - Space out writes (a batch of Issues got the first agent account flagged as spam)
   - Tag Issue numbers in commit messages because it's annoying when this doesn't happen (this is in Claude's instructions)

## General dev workflow:

1. Pull
   - Helpful script to update drafts repos:
      - `scripts/update-drafts-repos.sh`
2. Run the Docker container:
   - `.devcontainer/run.sh`
3. Run Claude in a worktree inside the container
4. Claude will push branches and open PRs
5. Fetch the branches (local checkout)
6. View on the host before merging on GitHub:
   - `bundle exec jekyll serve --config _config.yml,_config_local.yml --port PORT_NUMBER`

WSL leaves Zone.Identifier files behind when I copy things in from Windows. They're gitignored, but I still don't want them:
   - `find . -name '*Zone.Identifier*' -delete`


## Rebuilding the image after changes

This is automatic: `run.sh` stamps each image it builds with a hash of `.devcontainer/` and `kit.env`'s build settings, and rebuilds whenever that hash no longer matches the files on disk. So edit `kit.env` and just run it:
   - `.devcontainer/run.sh`

This exists because "does the image exist" and "does the image match the Dockerfile" are different questions, and only the second one is the one I care about -- I once added packages, rebuilt, and kept getting containers without them.

It compares file contents, so `touch` alone doesn't trigger a rebuild and undoing an edit goes back to the image that already matches. It can't see the base image or apt packages moving upstream, though, since nothing on disk changes when they do. For that, force it by hand:

```
.devcontainer/run.sh --rebuild
```

Or start from nothing (the container must be stopped first, see the notes at the bottom):

```
docker image list
docker image rm helen-triages-devcontainer
```
Then run the container again and `run.sh` will rebuild:
   - `.devcontainer/run.sh`


## Recipe data pipeline

https://github.com/DeckOfPandas/helen-triages/blob/main/model_instructions/PIPELINE.md

There's a Mermaid diagram at the top, ooOoooh.

Three ways in:
1. A claude.ai chat given three GitHub URLs, which hands back one envelope per recipe
2. An envelope reaches the repo as an `ingest` issue on a private repo (`/ingest-inbox`) or as a file in `tmp/inbox/` (`scripts/ingest_inbox.py --from-file`)
3. I dump photographs or screenshots in `tmp/inbox-food-recipes/` or `tmp/inbox-cocktail-recipes/`, or paste text, and `/ingest` transcribes

Then an intake pass results in ONE list of questions for me. Anything the source doesn't say is `QQ`.

The private drafts repos have numbered folders showing state to help me keep track of recipes I want to try: `1-rewrite/`, `2-make/`, `3-keep/`, `4-promote/`, and for cocktails `5-final-proofread/`.

Then Claude does a mechanical pass on what's in `4-promote`, then I proofread the rendered page, then I promote it or ask Claude to, in a PR, I merge, and the merge deploys.

`5-final-proofread/` is for the ones that come back to me. The mechanical pass fixes what the tests can name, but some things need a ruling only I can give — a garnish nothing has declared yet, an ingredient that turns out to be two ingredients — and those used to sit in `4-promote/` looking identical to the ones that were ready. Now `4-promote/` means waiting on Claude and `5-final-proofread/` means waiting on me, so I can see at a glance which pile is mine.

If Claude edits a live file, it sets `proofread: false` in the same commit, which takes the recipe off the live site, and what happens next depends on the size of the change (a word or a number: it asks me first; a derived value across a batch: it flips the flags and offers me the grant; anything else: one `blocked-on-helen` issue for the batch; something big: the file goes back to `4-promote/`, or to `5-final-proofread/` if fixing it needs me) — the table is PIPELINE.md §5.


## To reduce harassment by Claude, but safely

Principles:
1. Don't constantly ask me for permission to run commands that are obviously fine.
2. Don't print secrets.
3. Don't annihilate my repos.
4. Don't publish anything I haven't proofread.

### Don't harass me

Aims:
1. Claude Code only runs commands without asking when the command matches an allow rule and its static check finds no path outside the project.
2. Anything clever (paths built at run time, variable expansions) goes in a committed script the checker can read.
   - Claude being clever at the prompt means me clicking "yes" all day after 2-min instalments of not being able to get anything else done

How I try to achieve these two aims -- work that exists because Claude read my written rules and then broke or worked round most of them:

1. Hook:
   - `guard-unanalyzable-bash.py` refuses commands that would otherwise have to ask me:
      - heredocs
      - `$(...)` or backticks
      - a leading `cd`
      - a leading `git -C`
      - pipes
      - `&&`/`||`/`;` chains
      - globs in arguments
      - a leading `NAME=value`
      - unquoted parentheses
      - quoted `[`/`]`/`|` in a `sh scripts/...` call
      - `$[` outside single quotes
      - an unquoted lone `&`
   - Claude gets told no and writes a script instead, so I don't get a prompt -- it still allows redirection to a named file and plain `$VAR`

2. Allow-list (`.claude/settings.json`), every rule in it:
   - `sh scripts/gh-read.sh`: any REST read, GET only, my three repos only
   - Most of this list, the hooks and the wrappers now come from the kit (helen-contains-claude-webdev); ours are added in `.claude/settings.project.json`
   - `sh scripts/gh-agent.sh` for `issue list`, `issue view`, `issue comment`, `issue create`, `issue edit`, `pr list`, `pr view`, `pr diff`, `pr create` and `pr comment`
   - `sh scripts/gh-write.sh` (open a PR, replace a PR body, comment) and `sh scripts/github-public-status.sh` (the logged-out visibility check)
   - `sh scripts/check-link.sh` (does a link, or a page on the dev server, resolve) and `sh scripts/main-ci-status.sh` (is `main` deploying)
   - The three network wrappers: `git-push-agent.sh`, `git-fetch-agent.sh`, `git-clone-agent.sh`; and `git-nested.sh`, the only git inside a drafts clone
   - `git-fetch-main.sh` then `git merge origin/main`, `git branch --show-current`, `git add -- <paths>`, `git commit -F <file>`, and read-only git (`status`, `diff`, `log`, `show`, `blame`, `ls-tree`, `check-ignore`)
   - `python3 -m pytest` bare, `sh scripts/pytest.sh` for named test files (it refuses `--basetemp` and friends), `node --test`, `python3 scripts/verify.py`
   - The browser harness: `install.sh`, `build.sh`, `serve.sh`, `shoot.sh`, `crop.sh`, `styles.sh`, `gaps.sh`, `click-crop.sh`
   - Reading and writing to `/dev/null`, as an exact path; reading under `/opt` and under `/workspace/.claude/worktrees/`

3. Wrappers that check their own arguments:
   - Allow rules ending in * can obviously accept arguments that run programs (`git clone --template=`, `git fetch --upload-pack=`, `node --import`)
      - Kept to a reviewed list, mostly wrappers
      - Dry-run tests prove what each wrapper refuses
   - `git-push-agent.sh` refuses a push to the public `main` or the kit's, a bare refspec, other repos, and folders outside the checkout
   - `git-clone-agent.sh` and `git-fetch-agent.sh` refuse extra options such as `--template=` and `--upload-pack=`, which can run programs
   - `gh-read.sh` refuses every write flag, other repos, and any `--jq` expression that mentions `env`
   - `gh-write.sh` only makes its handful of writes, with the base always `main`, the body a real file under `tmp/`, and only the repos in my `scripts/github.local.conf` (the kit gets PRs only)
   - `github-public-status.sh` only accepts my GitHub pages and sends no credential

4. Tests guarding the allow list (`tests/kit/test_allow_list.py` and `tests/kit/test_wrappers.py`):
   - Every wrapper is run dry to prove what it refuses and what it passes through
   - Every allow rule that accepts arbitrary extra arguments must be on a reviewed list
   - No allow rule may open `gh ... api`, because it can merge
   - No allow rule may run a `tmp/` script: I chose "keep asking me please" 
   - Every allow-listed script exists

5. Habits, written in CLAUDE.md:
   - One command per call
   - Every python, ruby, node or perl program goes in a file, however short
      - Eventually achieved by me typing "please please please write those long lines to files"
   - Commit messages and PR or issue bodies go in files (`-F`, `--body-file`)
   - Anything that builds a path at run time goes in a committed wrapper, so no prompts for Helen

6. Brackets and pipes in quotes trigger prompts even in an allow-listed call:
   - Claude Code reads arguments as possible paths, so `--jq '[.state] | @tsv'` harasses me even though `gh-read.sh` is allow-listed
   - `gh-read.sh --fields state,merged_at` (or `--each` for lists) builds the jq inside the script, and `guard-unanalyzable-bash.py` refuses a quoted `[`, `]` or `|` in any `sh scripts/...` call
   - Every Bash description has to say what the call reads or writes, because I stopped reading prompts in the name of a quiet life

7. At session start, `session-ground-truth.py` reports the branch, whether the tree is clean, position against origin/main, and whether the drafts clones are present. This reduces Claude hassling me. (No network calls, which would be slow, resulting in me turning this feature off again).

8. Misc:
   - Scratch files live only in the project's `tmp/`, never the system `/tmp`, `~`, or job directories (written rule)
   - `blockReadsOutsideWorkingDirectories=true` blocks `Read`, `Grep` and `Glob` outside the project, with two read-only exceptions: `/opt` (the image's Playwright) and `/workspace/.claude/worktrees/` (the other worktrees), because these seem fair enough.

### Don't print secrets (again)

The GitHub token is visible in the container, passed in as an environment variable. So any process in the container can read it, and `docker inspect` on the host shows it -- fine for a single-user dev box.

Mitigations:
   - `gh-agent.sh` keeps the token's name out of every command, and every `gh` call goes through it
   - `git-credential-agent-token.sh` gives git the token over a pipe, never in a URL or in `.git/config`
   - `guard-token-expansion.py` refuses:
      - any `echo` or `printf` that mentions a secret, including through a pipe
         - even the harmless ones, because I shouldn't have to read a regex to know whether to reject a call -- I'm only human
      - the default-value expansions (`${TOK:-x}` and friends), which print the value when it's set
      - a token embedded in a URL (`https://user:$TOKEN@...`), in a command or inside a script it runs
      - anything shaped like a real GitHub token (`ghp_`, `github_pat_...`)
      - a `gh --jq` that reads the environment

### Don't annihilate my repos (twice and counting)

   - `guard-main-branch.py` refuses `git commit` or `git merge` while on `main`, in any repo, including through `cd`, and `git -C` is refused by `guard-unanalyzable-bash.py`
   - `guard-destructive-git.py` refuses `reset --hard`, `checkout`/`restore` over changed files, and `clean -f` when there's uncommitted work, naming what would be lost; and `stash drop`/`stash clear` whenever there's a stash
   - Deny rules block `pr merge` and `pr review` 
      - `pr merge` is denied in three spellings (`gh`, `.gh-runtime/bin/gh`, `sh scripts/gh-agent.sh`)
      - `pr review` is denied only through `gh-agent.sh`
      - A merge through the raw API (`sh scripts/gh-agent.sh api -X PUT .../pulls/N/merge`) is not denied -- it asks me, and a test forbids any allow rule for it
   - Deny rules block `chmod`, `chown` and `sudo`
   - A deny can't be overridden by an allow.
   - Written rules:
      - never merge -- the token can merge, so this rests on the rule, the deny list, and the API prompt
      - every PR's base is `main`, never stacked
      - check `git branch --show-current` in its own call before every commit
      - work in worktrees
      - no bursts of issues or PRs, since the spam flag
      - when I say I can't see something, believe me (and check it logged out with `github-public-status.sh`)
      - never broaden access

### Don't publish anything I haven't proofread.

   - Publish gate (`_plugins/publish_gate.rb`): content goes live only with `proofread: true` and `awaiting_fix: false`, and a cocktail also needs `rewritten: true` -- a missing or misspelled flag blocks it
   - Tests `test_agent_edited_recipes_are_not_marked_proofread` and `test_agent_edited_drinks_are_not_marked_proofread` read history -- if Claude's commit is the newest on a food or cocktail recipe, the file must say `proofread: false`
   - CI runs the tests before deployment

### Dear future Helen

1. If you value sanity, don't run `git worktree prune` on the host while container sessions are open:
   - Container worktrees are recorded as `/workspace/...`, which doesn't exist on the host, so `prune` orphans them
2. `run.sh` uses --rm, so exit the container before `docker image rm helen-triages-devcontainer`, or the removal is refused
3. Claude config and bundle cache are named volumes and survive a rebuild

---

## License

Code: [MIT](LICENSE).
Recipes and writing: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — reuse freely, just credit me.

Artwork: most of it is from a paid Shutterstock licence, which needs no credit. The exception:

- **The ship** (the SHIP IT? mark on the cocktails site, `_includes/icons/ship.svg`): created by Ricons, from the [Noun Project](https://thenounproject.com/). CC BY. The credit is owed visibly on the site, so it belongs on an attributions page, linked from the footer, once the icon set settles.

Fonts: Anton and Atkinson Hyperlegible Next, in the season pop-up, are under the [SIL Open Font License](https://openfontlicense.org/).

