---
name: pdz-ticketing
description: Use when a ready plan should become GitHub issues, when the state of tracked work must be read or recorded (what is ready, blocked, taken or done), when a project board should show it, or when issue records no longer match reality. Not for writing the plan itself (pdz-planning), doing a task (pdz-cooking) or closing a release (pdz-shipping).
license: MIT
metadata:
  owns: issue
  version: 0.2.0
---

# pdz-ticketing

Turns a plan into tracked work and keeps the record true. The plan owns the **design** of a task. GitHub owns its **status**. Nothing is written in both places.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- `plans/vX.Y.Z/plan.md` with status `ready` or `in-progress`, or one request to record.
- `.pdz/config.json` with `"tracker": "github"`. In `files` mode (the default) say that this repo tracks work in the plan and git, point to `pdz track status`, and stop. A config with only the old `tracking: true` also reads as `github`; `repo-check` warns about it.

## Output

| What | Where |
|---|---|
| One milestone per release, named `vX.Y.Z` | GitHub milestones |
| One release issue, one sub-issue per task | GitHub issues |
| The issue number of each task | the plan's last column, `Issue` |
| A board that mirrors the issues (optional) | GitHub Projects |

## The model

The type and priority labels, and these states, are the whole model. `pdz track status` works the state out from GitHub, so every agent reads the same answer.

| State | How it is known | Who sets it |
|---|---|---|
| ready | open, nothing below applies | - |
| in-progress | label `status:in-progress` | whoever starts it, with `pdz track move` |
| blocked | label `status:blocked`, or a task it depends on is open | `pdz track move --note`, or the plan |
| needs-detail | label `status:needs-detail` | whoever cannot start it |
| human | label `human-only` | the owner |
| review | an open pull request closes it | GitHub |
| done | closed | GitHub, on merge; the clear-status workflow removes the status label on close, and `track check` still flags one that stayed |

## Stages

### 1. Turn a plan into issues

1. Check the plan: every task row has tests and "done when" that a person can check. A task that needs more than one day is two rows. Fix the plan with pdz-planning first.
2. `pdz track sync plans/vX.Y.Z/plan.md --dry-run`, and read what it would create.
3. Run it without `--dry-run`. Running it again creates only what is missing.
4. Commit the plan, which now holds the issue numbers, through pdz-cooking.

A bug or idea that belongs to no plan is one issue from the repo's issue form, with the label `type:bug` or `type:feature`.

### 2. Read and record

- `pdz track status [--release vX.Y.Z]` lists every task and what is ready now.
- In a GitHub-tracked repo, `.github/workflows/status.yml` publishes the live task table from the default branch. Scheduled and manual runs catch changes that GitHub did not deliver as events. See `pdz-setup` for the workflow configuration.
- `pdz track move <n> in-progress` before work starts. It refuses a task somebody already took.
- `pdz track move <n> blocked --note "<why, and what would unblock it>"`.
- When work stops half way, leave a comment with the branch, what is done and what is next, so another agent can go on.

Never close an issue by hand to tidy up. A merged pull request with `Closes #<n>` closes it, and that is the proof.

### 3. Board (optional)

`pdz track board` creates a project, three views and the columns, then copies each issue's state onto it. It needs one more token permission, which only the owner can grant: `gh auth refresh -s project`. Without it, the command says so and nothing else is affected.

The board is a copy. Change the issue, then run the command again. Never move cards to record status.

### 4. Keep records true

`pdz track check` lists closed parents with open tasks, finished milestones left open, closed issues with a status label and merged pull requests with no issue. Fix each line, or say why it stays.

## Rules that do not bend

- Never put a secret, a person's details or a private name in an issue, a comment or a label. A public repo shows them to everyone, and no hook checks them.
- No tool or AI attribution in any issue or comment.
- Never delete an issue, a milestone or a label that the harness did not create.

## Report

The release, the issues created, what is ready now, and anything the owner must do by hand.
