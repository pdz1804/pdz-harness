---
id: 0005
title: Plans own the design of a task, issues own its status
status: proposed
superseded_in_part_by: 0007
date: 2026-12-15
---

# Plans own the design of a task, issues own its status

## Context

The plan's task table has a Status column that an agent edits by hand. Tracking on GitHub adds a second place that knows whether a task is done. Two copies of one fact drift apart.

## Options

| Option | Good | Bad |
|---|---|---|
| Plan owns everything, no issues | one file, works offline | no live view, no link to pull requests |
| Issues own everything | GitHub updates state on merge | the design is no longer reviewed with the code |
| Plan owns the design, issue owns the status | each fact has one home | reading status needs GitHub |

## Decision

With tracking on, the plan table holds the issue number in place of the Status column, and the issue holds the status. The plan's front matter keeps the release status. With tracking off, nothing changes. *(Replaced by decision 0007: the setting is now `tracker`, and `files` is the default.)*

## Consequences

Closing a task no longer needs a commit. An offline reader of the plan sees the design but not the progress. The decision is wrong if agents keep editing a Status column anyway, which the drift check reports.
