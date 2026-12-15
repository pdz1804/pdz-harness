---
title: v0.2.0, tracked work, a lead agent and a one-command install
status: in-progress
release: v0.2.0
created: 2026-12-15
updated: 2026-12-15
specs: [0003]
decisions: [0005, 0006]
---

# v0.2.0: tracked work, a lead agent and a one-command install

Goal: the owner gives one goal, the lead carries it to a release, and GitHub shows the truth at every step.

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| 1 | Track plans as milestones, issues and a board | scripts/track.mjs, scripts/lib/board.mjs, scripts/merge-gate.mjs | - | tests/track.test.mjs | a plan becomes issues once, and each has one state | #7 |
| 2 | Ticketing and leading skills, with three agents | skills/, agents/ | 1 | skill-check | every action has one owner and the lead owns none | #8 |
| 3 | Install on any computer with one command | scripts/install.mjs, package.json, .claude-plugin/ | 2 | tests/install.test.mjs, CI on three systems | npx puts skills and agents in place from a cache that then vanishes | #9 |

One after the other: each builds on the one before.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| GitHub changes the project or sub-issue commands | the board or sync command fails with gh's message | the issues stay; the board can be deleted |
| The gate refuses pull requests in a repo that does not want issues | "no linked issue" | set "tracking": false |
| An install overwrites someone's own files | install refuses and lists them | uninstall removes only what the manifest lists |

## Release check

| Check | How |
|---|---|
| install from GitHub | run the npx line into an empty home, then list skills and agents |
| tracked round trip | sync this plan, merge with Closes lines, run `track release v0.2.0` |
| board | `track board` after the owner grants the project scope |

The six other skills that spec 0001 names for v0.2.0 are not in this plan. They move to a later release.
