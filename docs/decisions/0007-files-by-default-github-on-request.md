---
id: 0007
title: Track work in files by default, in GitHub issues on request
status: proposed
date: 2026-12-15
supersedes: the last sentence of the decision in 0005
---

# Track work in files by default, in GitHub issues on request

## Context

Decision 0005 says that with tracking on, the issue holds a task's status, and that with tracking off nothing changes. In practice "off" meant a hand-edited Status column and no live view, and "on" was the only mode the tools were built for. A new repo that has no issues, or an owner who wants no issue noise, gets the worse half. The old setting is a boolean named `tracking`.

## Options

| Option | Good | Bad |
|---|---|---|
| Keep a boolean, `tracking` on or off | nothing to migrate | "off" has no defined behaviour, so every skill guesses |
| GitHub by default, files on request | live view and links from the start | needs `gh`, a token and network for the simplest repo; issue text is public in a public repo |
| Files by default, GitHub on request | works offline and in any repo; the plan stays the one document; the strong mode is still one setting away | in progress and review must be worked out, since nobody edits them |

## Decision

A setting `tracker` takes `"files"` or `"github"`, read by one helper, `trackerOf(config)`, in this order: `tracker`, then the old `tracking` key (`true` means `github`, `false` means `files`), then `"files"`.

In `files` mode:

- The plan's Status column is the record of `todo` and `done`. There is no `tasks.md`.
- In progress and in review are never written. They come from git: a worktree named after the task id means in progress, an open pull request for it means in review.
- `done` is written in the task's own pull request, so merging is what makes it true.
- `sync`, `labels` and `board` refuse with a message that names the setting. `status`, `move` and `release` work on the Status column.
- `sync` keeps rows already marked done as they are when a plan later moves to `github`.

In `github` mode nothing changes from 0005: the issue owns the status and the plan table holds the issue number. The merge gate still refuses a pull request without a closing line, and a config that has only the old `tracking: true` key must still be refused; a test proves it. `repo-check` warns about the old key.

This replaces the sentence "With tracking off, nothing changes" in 0005. The rest of 0005 stands.

## Consequences

A repo with no setting now behaves as `files`. A repo that had `tracking: true` keeps behaving as `github`. A repo that had no key and relied on the gate not asking for an issue is unchanged. The cost is one derived state that depends on git facts: a stale worktree reads as in progress, and `track check` lists such cases. The decision is wrong if agents keep committing in-progress marks by hand, or if owners keep switching to `github` within a release; then `github` should be the default.
