---
id: 0003
title: Work tracked on GitHub, led by one agent, in any coding agent
status: proposed
version: 1.0
created: 2026-12-15
updated: 2026-12-15
target_release: v0.2.0
---

# Work tracked on GitHub, led by one agent, in any coding agent

## Problem

Specs and plans are files, but the state of the work lives in chat sessions. When a session ends, nobody can say what is open, what is blocked, or which change delivered which promise. The kit also needs a person to call each skill in turn, and installs only from a clone.

## Who it is for

| Who | What they need |
|---|---|
| The repo owner | give one goal, and see what is open, done and released |
| An agent starting cold | pick up one item and know the files, the tests and "done when" |
| Someone on a new computer | one command, on Windows, macOS or Linux, for the coding agent they use |

## User stories

| # | As the owner I want to | Done when |
|---|---|---|
| 1 | turn a ready plan into tracked work | one command creates the release milestone, a release issue and one sub-issue per task; running it twice creates nothing new |
| 2 | see where the work stands | one command gives each task one state, worked out from GitHub |
| 3 | stop two agents taking the same task | taking a taken, waiting or person-only task is refused |
| 4 | trace a merged change back to its promise | a pull request without a linked issue is refused where tracking is on |
| 5 | trust that "released" means finished | a release is refused while a task is open; afterwards the milestone is closed |
| 6 | notice when records drift | one command lists each record somebody forgot |
| 7 | have a board and views without keeping them by hand | one command creates them and copies the state from the issues |
| 8 | hand a whole goal to one lead agent | it reads the state, gives tasks to workers and a fresh reviewer, and stops where only I may decide |
| 9 | install with one command | `npx` on any of the three systems puts the skills and agents in place |
| 10 | keep using repos that do not track work | with tracking off, every skill behaves as before |

## Not in scope

- Trackers other than GitHub.
- Recreating issues for work merged before tracking was turned on.
- Native plugin manifests for agents other than Claude Code. They read the shared skills folder, and a manifest nobody tested is worse than none.

## Constraints

- No packages: scripts use Node built-ins and `gh` (decision 0003).
- Issue text is public in a public repo and never passes a commit hook, so it is checked before it is sent.
- No tool attribution in issues, labels or comments.
- A project board needs a token permission that only the owner can grant.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-15 | First version |
