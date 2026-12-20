---
id: 0007
title: Track work in files by default, in GitHub issues on request
status: proposed
date: 2026-12-15
supersedes_in_part: 0005
---

# Track work in files by default, in GitHub issues on request

## Context

Decision 0005 says that with tracking on, the issue holds a task's status, and that with tracking off nothing changes. In practice "off" meant a hand-edited Status column and no live view, and "on" was the only mode the tools were built for. A new repo that has no issues, or an owner who wants no issue noise, gets the worse half. The old setting is a boolean named `tracking`.

## Options

| Option | Good | Bad |
|---|---|---|
| Keep a boolean, `tracking` on or off | nothing to migrate | "off" has no defined behaviour, so every skill guesses |
| GitHub by default, files on request | live view and links from the start | needs `gh`, a token and network for the simplest repo; issue text is public in a public repo |
| Files by default, GitHub on request | works in any repo with no tracker account; the plan stays the one document; the strong mode is still one setting away | in progress and review must be worked out, since nobody edits them |

## Decision

A setting `tracker` is read by one helper, `trackerOf(config)`. The rules are strict and fail closed:

- `tracker`, when present, is exactly `"files"` or `"github"`. `"Github"` or `true` is an error.
- `tracking`, the old key, when present, is a boolean (`true` means `github`, `false` means `files`). `"true"` is an error.
- Both keys present and disagreeing is an error. Both present and agreeing is allowed.
- Only a missing config, or a config with neither key, means `files`.
- Any error stops `merge-gate`, `track` and `repo-check`. None of them falls back to a mode.

In `files` mode:

- The plan's Status column holds `todo` and `done`. There is no `tasks.md`.
- `pdz-planning` alone writes marks in the plan. A task's pull request never edits `plans/<release>/plan.md`, so two tasks never collide on it. After a wave of merges the lead asks `pdz-planning` for one plan-update pull request that writes every mark.
- `pdz track status` shows the truth before the mark exists, from git facts, in this order: a merged pull request from the task's branch into the default branch means done, an open one means in review, a worktree or branch means in progress, else todo. A closed pull request that was not merged does not count as done. Nothing of this is committed. A task's branch is any `task/<name>` where `<name>` equals the lowercase task id or starts with `<id>-`, so `t1` never matches `t10`. Nothing is read from the worktree registry, because `worktree remove` deletes its entry once a task merges. Branches come from `git branch --list "task/*"`, worktrees from `git worktree list`, and pull requests from one search per state for all task branches, `gh pr list --state merged --search "head:task/" --json number,headRefName,baseRefName --limit 100` (and `--state open` for review), where the search matches loosely so each result is still filtered locally by that rule, which also finds a deleted branch. The query also asks for `mergedAt`. One search per state rather than one per task keeps the search API calls constant however many tasks the plan has. A merged pull request counts as done only when its `baseRefName` is the default branch and it was merged at or after the commit that first added the plan file, because task ids restart each release: an older `task/t1-...` must not mark this release's T1 done. A shallow clone, an uncommitted plan, a failed git call or a merge with no merge time gives "unknown" (fail closed). When two plan ids match one branch name (`T1` and `T1-fix`), the longest id owns the branch, pull request and worktree. The default branch is read with `gh repo view --json defaultBranchRef`; if that lookup fails the state is "unknown" and `check` and `release` say "cannot verify" (fail closed), never a guess of `main`. If a query returns exactly 100 rows it may be cut short, so the state is "unknown" and `check` and `release` say "cannot verify". That one search covers every `task/` branch in the repository, not only this release's, so merged task pull requests from earlier releases count toward the 100-row cap and can make this release's states "unknown" as well. An open follow-up pull request `task/<id>-fix` after the task merged does not change a done task; this is accepted.
- The facts are read on one machine. Without `gh` the derived state is "unknown", `status` prints it, and `check` and `release` say "cannot verify" instead of "disagree".
- `track check` reports every row that disagrees with what was derived, and `track release` refuses while one does. `track move` refuses `in-progress`, `review` and `blocked`, which are derived and never written; `todo` and `done` are written only by `pdz-planning` in its plan-update pull request. Needs-detail and blocked show as a `Note` text on the plan row, not as a state; `Note` is an optional table column placed before Status, which `parsePlan` accepts. In `files` mode `track move` takes a task id such as `T2`, not an issue number. `check` compares done-ness only, since the plan holds `todo` and `done`, and it also lists a worktree whose task already derives as done. The plan-update pull request's branch is `plan/<version>`, so it never matches a task. That branch is made with plain `git switch -c plan/<version>`, not `worktree create`, since worktree names cannot carry dots.
- `track status`, `check` and `move` take `--release vX.Y.Z`, and `release` takes the version; without it the one plan in progress is used, and none or several is a refusal. `track move <id> done` is accepted only when the task is derived as done.
- `sync`, `labels` and `board` refuse with a message that names the setting. `status`, `move` and `release` work on the Status column.
- `sync` keeps rows already marked done as they are when a plan later moves to `github`, and warns when such a row still has an open issue.

In `github` mode nothing changes from 0005: the issue owns the status and the plan table holds the issue number. The merge gate still refuses a pull request without a closing line, and a config that has only the old `tracking: true` key must still be refused; a test proves it. `repo-check` warns about the old key.

This replaces only the last sentence of 0005's decision, "With tracking off, nothing changes". The rest of 0005 stands. The partial supersession is shown in 0005's front matter (`superseded_in_part_by: 0007`) and beside the sentence itself.

## Consequences

A repo with no setting now behaves as `files`. A repo that had `tracking: true` keeps behaving as `github`. A repo that had no key and relied on the gate not asking for an issue is unchanged. The cost is one derived state that depends on git facts: a stale worktree reads as in progress, and `track check` lists such cases; the plan can lag behind the merged pull requests until the lead's plan-update pull request lands. The decision is wrong if agents keep committing in-progress marks by hand, or if owners keep switching to `github` within a release; then `github` should be the default.
