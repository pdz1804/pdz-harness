---
title: v0.4.0, live status while work runs, and miner lint hardening
status: ready
release: v0.4.0
created: 2026-12-16
updated: 2026-12-17
specs: [0001, 0003, 0004]
decisions: []
---

# v0.4.0: live status while work runs, and miner lint hardening

Goal: the owner never has to ask "status?". While agents or CI run, a short status arrives every 2 to 5 minutes, and the milestone page changes by itself on every issue, pull request and review event. The miner gaps in issue #48 are closed.

Why: in the v0.3.0 and first tracked-app runs, the lead worked for hours in the background and the owner had to ask for status several times. A background lead cannot speak to the owner until it ends, so the cadence has to live in the session the owner is reading, and the page has to be written by GitHub itself.

## Status cadence in chat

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

The milestone page must show each change when it happens, without an agent remembering to write it.

| Rule | Value |
|---|---|
| Command | `pdz track publish [vX.Y.Z]`; with no version, every open milestone named `vX.Y.Z`, skipping one whose plan is not on the checked-out branch (exit 0); with a version and no plan it refuses. `--dry-run` prints and writes nothing. Refused in files mode |
| Where | a block between `<!-- pdz-status:start -->` and `<!-- pdz-status:end -->` in the milestone description; other text is kept |
| Columns | task id and title (from the committed plan, markdown and `@` escaped), issue, pull request, state. No other free text, never an issue or pull request title |
| States | ready, in progress, waiting for review, must fix, ready to merge, blocked, needs detail, human, merged, closed |
| merged or closed | merged only when a merged pull request closed the issue; any other closed issue is "closed" |
| review split | from the newest trusted agent verdict on the head commit: none or an older commit is "waiting for review"; `must-fix` and `cannot-verify` are "must fix"; `ready` is "ready to merge" |
| Trusted | an open pull request counts only when its branch is in the same repository; a merged one always counts. A verdict counts only with `reviewer=agent` from the config's `trustedReviewers` or that pull request's author. A review bot's verdict is not read: the merge gate judges it, the page does not |
| Time | `updated YYYY-MM-DD HH:mm (UTC+hh:mm)` in the zone set by `timezone` in `.pdz/config.json` (an IANA name), labelled UTC when unset; an unknown zone is an error |
| No change | the description is written only when the table differs, so the time means "last change" |
| Cut-off lists | a query that returns its limit is an error, never a partial table |
| Shared code | the verdict marker reader moves to `scripts/lib/verdict.mjs`, used by `merge-gate` and `publish` |
| Started work | `pdz track move <n> in-progress` stays the one step an agent does itself |
| Project board | stays a copy refreshed by command: updating it from Actions needs an owner token, which is out of scope |

## The workflows

| Rule | Value |
|---|---|
| Writer | `status.yml`, always run from the default branch's file: `issues`, `issue_comment` (pull requests only), `pull_request_target` (opened, reopened, closed, synchronize, edited, ready_for_review, converted_to_draft), `workflow_run` (completed, of the signal) and `workflow_dispatch` |
| Review events | a review event would run the pull request's own workflow file, so `status-signal.yml` runs on `pull_request_review` with `permissions: {}`, no checkout and one echo step; `status.yml` listens for its end with `workflow_run` |
| Code it runs | checks out only the default branch (`persist-credentials: false`); never the pull request head; no event text in `run:`; in another repo the harness is checked out at a pinned 40-character commit that `pdz-setup` writes |
| Permissions | `contents: read`, `pull-requests: read`, `issues: write`; nothing else |
| Order | one repository-wide workflow-level concurrency group, `cancel-in-progress: false`; each run reads live state, so a dropped waiting run loses nothing |
| Checks on a pull request | its jobs count in the merge gate like any other; the gate is not changed to skip them |
| Scanner | a zizmor ignore for each flagged trigger, with its reason, judged by a security review; the asset copy is scanned too |

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | Contract: stories for the status cadence and the live page | docs/specs/0001-coding-harness.md, docs/specs/0003-work-tracking.md | - | npm run check | 0001 states the chat cadence; 0003 has a story for publish, its states, trusted data, the time line and the triggers | #66 |
| T4 | Miner lint and redaction: the gaps in #48 | scripts/mine.mjs, scripts/lib/redact.mjs, scripts/lib/draft.mjs, scripts/private-check.mjs, tests/mine.test.mjs, tests/checks.test.mjs | - | tests/mine.test.mjs with made-up data | every case listed in #48 has a test that failed before the fix | #48 |
| T2 | Lead skill: start the status timer at the first hand-out, keep it, remove it at the end | skills/pdz-leading/SKILL.md, tests/checks.test.mjs | T1, T4 | skill-check, a checks.test.mjs case that the 2 to 5 minute range is in the skill | the Report and Loop sections carry every row of the chat table | #67 |
| T6 | `pdz track publish` | scripts/track.mjs, scripts/merge-gate.mjs, scripts/lib/verdict.mjs, tests/track.test.mjs, tests/merge-gate.test.mjs | T1 | made-up data covers every state, an outside fork, an untrusted verdict, escaping, the zone, and no write on no change | each row of the GitHub table has a test | #68 |
| T3 | Other long waits report on the same cadence | skills/pdz-cooking/SKILL.md, skills/pdz-shipping/SKILL.md | T2 | skill-check | waiting on CI, a review or a deploy points to the lead's cadence; the existing 30 second CI poll and bot time limits stay | #69 |
| T7 | Workflows that run publish on every event, added by setup to tracked repos; `track check` says so when a status label may still be being cleared (#64) | .github/workflows/status.yml, .github/workflows/status-signal.yml, .github/workflows/ci.yml, .pdz/config.json, skills/pdz-setup, skills/pdz-ticketing, scripts/track.mjs, tests/track.test.mjs, tests/checks.test.mjs | T6, T2 | tests that the writer never checks out pull request code and has no other write permission; zizmor on both copies; `track check` on an issue closed minutes ago with a status label | on the next real pull request after the merge, opening, reviewing and merging each change the page with no agent step; `track check` says a status label on a just-closed issue may still be being cleared (#64) | #70 |
| T5 | Release docs | README.md, CHANGELOG.md, docs/releases/v0.4.0.md, package.json, .claude-plugin/plugin.json | T3, T4, T7 | npm run check, install into an empty home | the documents name what ships | #71 |

Run at the same time, at most two: T1 with T4, then T2 with T6, then T3 with T7. T5 alone. No pair shares a file.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| Frequent reports cost tokens on long runs | usage per run; unchanged reports are one line | raise the interval to 5 minutes |
| The timer outlives the work | a report arrives after the final report | remove it by its id |
| A host has no timer | the lead says so in its first report | report at each step instead |
| A workflow with write access runs on outside pull requests | security review of both workflows | delete the two workflow files |
| A failed status run blocks merges, also on the pull request that repairs it, because it runs the default branch's file | the merge gate names the job | disable the workflow (`gh workflow disable`), push a new commit, merge the fix, enable it again |

## Release check

| Check | How |
|---|---|
| The lead skill asks for a timer and removes it | run a real headless host session in an isolated home on the released skills and read its transcript; reports arriving unasked in the owner's own session cannot be proven by a background lead and is reported as not run unless that session shows it |
| Miner cases | the #48 examples run through `mine lint` on a draft and through `mine mine` on made-up logs under a temporary home |
| Page stays current | open, review and merge a real pull request after the workflows are on main; the table changes each time with no agent step, proven by the run logs and the milestone's `updated_at` |
