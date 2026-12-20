# pdz-harness

Skills and scripts that take coding work from a spec to a tested release, for any coding agent, in any repo, on Windows, macOS and Linux.

Each risky step has one owner skill, and every yes-or-no rule is a script: work cannot be merged while a job is unfinished, a log has an unexplained error, or a review comment is open.

Work is tracked in files by default, in the plan and in git, and in GitHub issues when you ask for it. Before a build, a design-pattern fit check says when a pattern is too much, and an existing codebase moves to a new shape in safe slices. `pdz-improving` turns what you repeat with your coding agents into skills you have read first.

## What is inside

| Skill | One job |
|---|---|
| `pdz-setup` | Bring a new or existing repo up to the standard |
| `pdz-spec` | Say what to build, and for whom |
| `pdz-planning` | Say how to build it, and in which release |
| `pdz-cooking` | Turn one or more planned tasks into pull requests, each in its own worktree |
| `pdz-reviewing` | Judge one change: a verdict, a summary, and comments on the exact lines |
| `pdz-shipping` | Merge, release, test what was released, undo it |
| `pdz-ticketing` | Keep each task's state: in the plan and git by default, or as GitHub issues, a milestone and a board when the `tracker` setting says `github` |
| `pdz-leading` | Drive a whole goal, handing work to worker and reviewer subagents |
| `pdz-architecture` | Design a system, or judge an existing one; checks which design pattern fits a need (and when none does), and moves existing code to a new shape in safe slices (Refactor mode) |
| `pdz-testing` | Design the tests and keep them fast |
| `pdz-debugging` | Prove the cause of a failure |
| `pdz-docs` | Keep repo docs true to the code |
| `pdz-understanding` | Explain a repo, library, paper or idea to a reader |
| `pdz-researching` | Answer an open question from several sources |
| `pdz-improving` | Find what you repeat in your own agent history and turn it into a skill you approved |

That makes 15 skills. Three agents come with them: `pdz-lead`, `pdz-worker` and `pdz-reviewer`.

While agents or CI run, `pdz-leading` reports a short status every 2 to 5 minutes in the owner's session. In GitHub mode, `pdz track publish [vX.Y.Z]` writes the live task table to the milestone, and the setup workflow refreshes it on issue, pull request and review events.

The scripts behind them:

| Command | Says yes only when |
|---|---|
| `merge-gate` | every job finished and passed (a required job that skipped every real step blocks), logs are clean, every review thread is resolved, and a verdict exists for this exact commit; with `--repo` the config comes from the base branch |
| `approvals` | a standing approval for `release` or `login` is live: added from a terminal only, signed by the settings owner login, in scope for the repo, not expired and at most 90 days off |
| `repo-check` | the repo has what the [standard](docs/specs/0002-repo-standard.md) requires for its kind |
| `worktree` | a worktree is created from a freshly fetched base (needs a reachable `origin`; `--no-fetch` branches from the local base and warns it may be stale), and removed only when its work is merged and nothing is left behind |
| `post-comment` | the file has no control character or tab after a letter, and the posted comment reads back byte for byte equal to the file |
| `post-review` | every must-fix or should-fix comment lands on a changed line, and nits go to the summary under `### Nits`; the summary and every comment body pass the same text check |
| `skill-check` | skill names, sizes and links are right, and each action has exactly one owner |
| `private-check` | no secret, home folder, private link or private word is in the files or git history (GitHub's own bot trailers excepted), and with `--published` none is in the published GitHub text or old commits |
| `release-notes` | a release body has no front matter and its repository-relative links point at the tag |
| `track` | in `files` mode, a task's state matches git and a release has no task left; in `github` mode, a plan becomes issues once, a taken task is not taken twice, a release has no open task, and `publish` writes the live milestone table |
| `mine` | `mine` counts repeated flows in your Claude and Codex history, redacted and kept outside every repo; `lint` refuses a draft with a URL or a shell line; `install` copies a draft you approved by its hash; `purge` empties what was kept |
| `page` | a Markdown document turned into a reading page reads well in light, dark and phone width |

## Install

Needs Node 22 or later, git, and the GitHub CLI (`gh`). The same line works on Windows, macOS and Linux:

```sh
npx -y github:pdz1804/pdz-harness#v0.5.0 install
```

This pins the latest released tag; use `#main` instead of `#v0.5.0` to track unreleased changes on `main`.

| Coding agent | Where it finds the skills |
|---|---|
| Claude Code | `~/.claude/skills`, agents in `~/.claude/agents` |
| Codex | `~/.agents/skills`, agents in `~/.codex/agents` |
| Cursor, GitHub Copilot CLI, opencode, Antigravity, Gemini CLI | `~/.agents/skills`, as their documentation states; not tried by us |

Claude Code can use the plugin marketplace instead: `/plugin marketplace add pdz1804/pdz-harness`, then `/plugin install pdz@pdz-harness`.

To work on the harness itself, clone it and run `node scripts/pdz.mjs install`, which links to your clone. A `pdz-*` folder or file that the installer did not create is never touched. Upgrade with `npx -y github:pdz1804/pdz-harness#v0.5.0 install` again (or `git pull` in a clone). Remove everything with `npx -y github:pdz1804/pdz-harness#v0.5.0 install --uninstall`.

Then fill in `~/.pdz/settings.json`:

| Setting | Used for |
|---|---|
| `coAuthor` | the line every commit must end with, such as `Your Name <you@example.com>` |
| `footer` | the last line of every reading page |
| `privateWords` | words that must never reach a public repo |
| `reviewBot` | `trigger` (the comment that asks your review bot) and `login` (its account) |
| `worktreeRoot` | where task worktrees are created |
| `improve` | `exemplars` (default `false`) lets `mine` keep short redacted examples of your own prompts; `sinceDays` (default 90) is how far back it reads |
| `decider` | the agent that settles open choices for you, such as `a fresh agent on the strongest model`. Empty means the lead asks you. Each choice is logged in `docs/decisions/log.md` |
| `ownerLogin` | your GitHub login; `pdz approvals check` refuses a standing approval made in any other name |
| `standingApprovals` | entries `{id, approvedBy, scope, repo, expires, note}` the owner pre-approves for `release` or `login` steps; `scope` is stored as a list such as `["release"]`; write entries only with `pdz approvals add` in your own terminal, and the lead cites the id `pdz approvals check` returns |

## Where work is tracked

A repo chooses in `.pdz/config.json`:

| `tracker` | Where a task's state lives |
|---|---|
| `files` (default, also when the key is missing) | The plan's Status column holds `todo` and `done`. In progress, in review and done are read from git and open or merged pull requests |
| `github` | One issue per task, a milestone and an optional board; `merge-gate` refuses a pull request that closes no issue |

The value must be exactly `files` or `github`; anything else stops `merge-gate`, `track` and `repo-check`. The old boolean `tracking` key still works (`true` means `github`) but is legacy: `repo-check` warns about it, and a config where the two keys disagree is an error.

## Use

Give the lead a goal: `/pdz-leading build <what>`. Or call one step yourself.

In Claude Code, type `/pdz-cooking` (or any skill name). In Codex, type `$pdz-cooking`. Both tools also pick a skill on their own when your request matches its description.

## Run the tests

```sh
npm run setup   # turns on the git hooks
npm test        # all tests
npm run check   # skill-check, private-check --all, repo-check and npm test
```

`npm run check` does not cover three CI jobs:

| CI job | Command | Needs |
|---|---|---|
| `secrets` | gitleaks over the full git history | gitleaks, in CI only |
| `workflows` | zizmor over the workflows | `uvx`, in CI only |
| `pages` | `node scripts/pdz.mjs page build plans/v0.1.0/plan.md --out .pdz/out/plan.html`, then `page check .pdz/out/plan.html --out .pdz/out/shots` | Chrome or Edge, or `PDZ_CHROME` pointing at a Chromium browser |

CI's `checks` job also parses every script with `node --check`.

## How it is built

- [Architecture](docs/architecture/overview.md) and [test map](docs/architecture/tests.md)
- [Decisions](docs/decisions/), [specs](docs/specs/) and the [plans](plans/)
- [Security policy](SECURITY.md)

MIT licence.
