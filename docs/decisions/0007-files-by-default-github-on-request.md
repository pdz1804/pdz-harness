---
id: 0007
title: Track work in files by default, in GitHub issues on request
status: proposed
date: 2026-12-15
supersedes_in_part: 0005 (only its last sentence of the decision)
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
- `pdz track status` shows the truth before the mark exists, from git facts. A task matches a worktree or branch whose name starts with the lowercased task id followed by `-` or the end of the name, so `t1` never matches `t10`. A worktree or branch of the task means in progress; an open pull request from it means in review; a merged pull request from it means done. Nothing of this is committed.
- The facts are read on one machine. Without `gh`, `status` cannot see pull requests and prints "review unknown" for them.
- `track check` reports every row that disagrees with what was derived, and `track release` refuses while one does.
- `sync`, `labels` and `board` refuse with a message that names the setting. `status`, `move` and `release` work on the Status column.
- `sync` keeps rows already marked done as they are when a plan later moves to `github`.

In `github` mode nothing changes from 0005: the issue owns the status and the plan table holds the issue number. The merge gate still refuses a pull request without a closing line, and a config that has only the old `tracking: true` key must still be refused; a test proves it. `repo-check` warns about the old key.

This replaces the sentence "With tracking off, nothing changes" in 0005. The rest of 0005 stands. The partial supersession is shown in 0005's front matter (`superseded_in_part_by: 0007`) and beside the sentence itself.

## Consequences

A repo with no setting now behaves as `files`. A repo that had `tracking: true` keeps behaving as `github`. A repo that had no key and relied on the gate not asking for an issue is unchanged. The cost is one derived state that depends on git facts: a stale worktree reads as in progress, and `track check` lists such cases; the plan can lag behind the merged pull requests until the lead's plan-update pull request lands. The decision is wrong if agents keep committing in-progress marks by hand, or if owners keep switching to `github` within a release; then `github` should be the default.
