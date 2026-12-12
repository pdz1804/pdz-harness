# pdz-harness

Skills and scripts that take coding work from a spec to a tested release, for **Claude Code** and **Codex**, in any repo.

Each risky step has one owner skill, and every yes-or-no rule is a script: work cannot be merged while a job is unfinished, a log has an unexplained error, or a review comment is open.

## What is inside

| Skill | One job |
|---|---|
| `pdz-setup` | Bring a new or existing repo up to the standard |
| `pdz-spec` | Say what to build, and for whom |
| `pdz-planning` | Say how to build it, and in which release |
| `pdz-cooking` | Turn one or more planned tasks into pull requests, each in its own worktree |
| `pdz-reviewing` | Judge one change: a verdict, a summary, and comments on the exact lines |
| `pdz-shipping` | Merge, release, test what was released, undo it |

The scripts behind them:

| Command | Says yes only when |
|---|---|
| `merge-gate` | every job finished and passed, logs are clean, every review thread is resolved, and a verdict exists for this exact commit |
| `repo-check` | the repo has what the [standard](docs/specs/0002-repo-standard.md) requires for its kind |
| `worktree` | a worktree is created from a fresh base, and removed only when its work is merged and nothing is left behind |
| `post-review` | every line comment lands on a changed line |
| `skill-check` | skill names, sizes and links are right, and each action has exactly one owner |
| `private-check` | no secret, home folder, private link or private word is in the files |
| `page` | a Markdown document turned into a reading page reads well in light, dark and phone width |

## Install

Needs Node 22 or later, git, and the GitHub CLI (`gh`).

```sh
git clone https://github.com/pdz1804/pdz-harness
cd pdz-harness
node scripts/pdz.mjs install
```

This links each `skills/pdz-*` folder into `~/.claude/skills` (Claude Code) and `~/.agents/skills` (Codex), and links the repo to `~/.pdz/harness` so skills can call the scripts. A `pdz-*` folder that the installer did not create is never touched. Then fill in `~/.pdz/settings.json`:

| Setting | Used for |
|---|---|
| `coAuthor` | the line every commit must end with, such as `Your Name <you@example.com>` |
| `footer` | the last line of every reading page |
| `privateWords` | words that must never reach a public repo |
| `reviewBot` | `trigger` (the comment that asks your review bot) and `login` (its account) |
| `worktreeRoot` | where task worktrees are created |

Upgrade with `git pull`. Remove everything the installer added with `node scripts/pdz.mjs install --uninstall`.

## Use

In Claude Code, type `/pdz-cooking` (or any skill name). In Codex, type `$pdz-cooking`. Both tools also pick a skill on their own when your request matches its description.

## Run the tests

```sh
npm run setup   # turns on the git hooks
npm test        # all tests
npm run check   # everything CI checks
```

## How it is built

- [Architecture](docs/architecture/overview.md) and [test map](docs/architecture/tests.md)
- [Decisions](docs/decisions/), [specs](docs/specs/) and the [v0.1.0 plan](plans/v0.1.0/plan.md)
- [Security policy](SECURITY.md)

MIT licence.
