# pdz-harness

Skills and scripts that take coding work from a spec to a tested release, for any coding agent, in any repo, on Windows, macOS and Linux.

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
| `pdz-ticketing` | Track a plan as GitHub issues, a milestone and a board |
| `pdz-leading` | Drive a whole goal, handing work to worker and reviewer subagents |
| `pdz-architecture` | Design a system, or judge an existing one |
| `pdz-testing` | Design the tests and keep them fast |
| `pdz-debugging` | Prove the cause of a failure |
| `pdz-docs` | Keep repo docs true to the code |
| `pdz-understanding` | Explain a repo, library, paper or idea to a reader |
| `pdz-researching` | Answer an open question from several sources |

Three agents come with them: `pdz-lead`, `pdz-worker` and `pdz-reviewer`.

The scripts behind them:

| Command | Says yes only when |
|---|---|
| `merge-gate` | every job finished and passed, logs are clean, every review thread is resolved, and a verdict exists for this exact commit |
| `repo-check` | the repo has what the [standard](docs/specs/0002-repo-standard.md) requires for its kind |
| `worktree` | a worktree is created from a fresh base, and removed only when its work is merged and nothing is left behind |
| `post-review` | every line comment lands on a changed line |
| `skill-check` | skill names, sizes and links are right, and each action has exactly one owner |
| `private-check` | no secret, home folder, private link or private word is in the files |
| `track` | a plan becomes issues once, a taken task is not taken twice, and a release has no open task |
| `page` | a Markdown document turned into a reading page reads well in light, dark and phone width |

## Install

Needs Node 22 or later, git, and the GitHub CLI (`gh`). The same line works on Windows, macOS and Linux:

```sh
npx -y github:pdz1804/pdz-harness install
```

| Coding agent | Where it finds the skills |
|---|---|
| Claude Code | `~/.claude/skills`, agents in `~/.claude/agents` |
| Codex | `~/.agents/skills`, agents in `~/.codex/agents` |
| Cursor, GitHub Copilot CLI, opencode, Antigravity, Gemini CLI | `~/.agents/skills`, as their documentation states; not tried by us |

Claude Code can use the plugin marketplace instead: `/plugin marketplace add pdz1804/pdz-harness`, then `/plugin install pdz@pdz-harness`.

To work on the harness itself, clone it and run `node scripts/pdz.mjs install`, which links to your clone. A `pdz-*` folder or file that the installer did not create is never touched. Upgrade by running the command again (or `git pull` in a clone). Remove everything with `npx -y github:pdz1804/pdz-harness install --uninstall`.

Then fill in `~/.pdz/settings.json`:

| Setting | Used for |
|---|---|
| `coAuthor` | the line every commit must end with, such as `Your Name <you@example.com>` |
| `footer` | the last line of every reading page |
| `privateWords` | words that must never reach a public repo |
| `reviewBot` | `trigger` (the comment that asks your review bot) and `login` (its account) |
| `worktreeRoot` | where task worktrees are created |
| `decider` | the agent that settles open choices for you, such as `a fresh agent on the strongest model`. Empty means the lead asks you. Each choice is logged in `docs/decisions/log.md` |

## Use

Give the lead a goal: `/pdz-leading build <what>`. Or call one step yourself.

In Claude Code, type `/pdz-cooking` (or any skill name). In Codex, type `$pdz-cooking`. Both tools also pick a skill on their own when your request matches its description.

## Run the tests

```sh
npm run setup   # turns on the git hooks
npm test        # all tests
npm run check   # everything CI checks
```

## How it is built

- [Architecture](docs/architecture/overview.md) and [test map](docs/architecture/tests.md)
- [Decisions](docs/decisions/), [specs](docs/specs/) and the [plans](plans/)
- [Security policy](SECURITY.md)

MIT licence.
