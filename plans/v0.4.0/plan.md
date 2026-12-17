---
title: v0.4.0, live status while work runs, and miner lint hardening
status: draft
release: v0.4.0
created: 2026-12-16
updated: 2026-12-16
specs: [0001, 0004]
decisions: []
---

# v0.4.0: live status while work runs, and miner lint hardening

Goal: the owner never has to ask "status?". While agents or CI run, a short status arrives every 2 to 5 minutes. The miner gaps in issue #48 are closed.

Why: in the v0.3.0 and first tracked-app runs, the lead worked for hours in the background and the owner had to ask for status several times. A background lead cannot speak to the owner until it ends, so the cadence has to live in the session the owner is reading.

## Status cadence

| Rule | Value |
|---|---|
| When | from the first hand-out until the work ends or stops on a blocker |
| How often | every 2 to 5 minutes, default 5; the owner may set a value in that range |
| Who reports | the session the owner reads, using a timer the host offers (loop or cron) |
| No timer on the host | say so once, then report at every step the session regains control |
| Changed | one small table: merged, in review, not started, release, blockers or red CI |
| Unchanged | one line |
| Source | live state (git, pull requests, issues, CI), never a worker's claim |
| Effect on the work | read only: a status check edits, merges and messages nothing |
| End | the timer is removed with the final report |

## Live status on GitHub

The milestone page and the issues must show each change when it happens, without an agent remembering to write it.

| Rule | Value |
|---|---|
| Where | a state table with a timestamp at the top of the milestone description |
| States | ready, in progress, review (must fix or ready), blocked, merged |
| Source | issues, labels, pull requests and review comments; nothing typed by hand |
| Who writes | one command, `pdz track publish vX.Y.Z`, run by a workflow on every issue, pull request and review event |
| Started work | `pdz track move <n> in-progress` stays the one step an agent does itself |
| Project board | stays a copy refreshed by command: updating it from Actions needs an owner token, which is out of scope |

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | Contract: add the status cadence story to spec 0001 | docs/specs/0001 | - | npm run check | the story states the table above | |
| T2 | Lead skill: start the status timer at the first hand-out, keep it, remove it at the end | skills/pdz-leading/SKILL.md | T1 | skill-check, a checks.test.mjs case that the 2 to 5 minute range is in the skill | the Report and Loop sections carry every row of the table | |
| T3 | Other long waits report on the same cadence | skills/pdz-cooking/SKILL.md, skills/pdz-shipping/SKILL.md | T2 | skill-check | waiting on CI, a review or a deploy points to the lead's cadence; the existing 30 second CI poll and bot time limits stay | |
| T4 | Miner lint and redaction: the gaps in #48 | scripts/mine.mjs, scripts/lib/, tests/mine.test.mjs | - | tests/mine.test.mjs with made-up data | every case listed in #48 has a test that failed before the fix | #48 |
| T6 | `pdz track publish`: write the state table into the milestone description | scripts/track.mjs, scripts/lib/, tests/ | T1 | made-up issue and pull request data covers every state; a second run changes nothing but the time | the table matches `pdz track status` | |
| T7 | Workflow that runs it on every event, added by setup to tracked repos | .github/workflows/, skills/pdz-setup, skills/pdz-ticketing | T6 | a test that the workflow never checks out pull request code | opening, reviewing and merging a pull request each change the page | |
| T5 | Release docs | README.md, CHANGELOG.md, docs/releases/v0.4.0.md, package.json, .claude-plugin/plugin.json | T3, T4, T7 | npm run check, install into an empty home | the documents name what ships | |

T4 shares no file with T2 and T3.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| Frequent reports cost tokens on long runs | usage per run; unchanged reports are one line | raise the interval to 5 minutes |
| The timer outlives the work | a report arrives after the final report | remove it by its id |
| A host has no timer | the lead says so in its first report | report at each step instead |
| A workflow with write access runs on outside pull requests | review of the workflow | run only the default branch script, grant issues: write and pull-requests: read only |

## Release check

| Check | How |
|---|---|
| Reports arrive unasked | hand out a task that runs over 10 minutes; at least two reports arrive 2 to 5 minutes apart |
| Timer stops | no report after the final one |
| Miner cases | the #48 examples run through `mine lint` on fixtures |
| Page stays current | open, review and merge a test pull request; the table changes each time with no agent step |
