---
title: v0.3.0, patterns, learning from history and files-first tracking
status: in-progress
release: v0.3.0
created: 2026-12-15
updated: 2026-12-15
specs: [0001, 0003, 0004]
decisions: [0005, 0007]
---

# v0.3.0: patterns, learning from history and files-first tracking

Goal: choose designs from a need and refactor in safe slices; turn the owner's repeated flows into reviewed skills; and let a repo track work in its plan and git with no GitHub issues. Research: [research.md](research.md). v0.2.1 (the Windows worktree fix) ships alone before this release.

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | This contract: specs, decision 0007, plan, research, log rows | docs/specs/0001, 0003, 0004, docs/decisions/0005, 0007, log.md, plans/v0.3.0/ | - | npm run check | merged | |
| T2 | Tracker scripts: `tracker` setting, `track`, merge gate, repo-check, configs | scripts/lib/settings.mjs, scripts/track.mjs, scripts/merge-gate.mjs, scripts/repo-check.mjs, .pdz/config.json, skills/pdz-setup/assets/pdz-config.json, tests/track.test.mjs, tests/merge-gate.test.mjs, tests/repo-check.test.mjs | T1 | the three test files; a config with only the old key still blocks without "Closes #n" | `trackerOf` gives files by default; `sync`, `labels` and `board` refuse in files mode; status is derived from worktrees and pull requests; `repo-check` warns about the old key | |
| T3 | Patterns: `pdz-architecture` Refactor mode, migration stage, fit check, references | skills/pdz-architecture/ (SKILL.md, references/pattern-index.md, fit-check.md, refactor-migration.md), scripts/skill-check.mjs, tests/checks.test.mjs | T1 | skill-check, checks.test.mjs: every pattern-index row has an https link, and every description carries "Not for" | the skill offers a fit check and a Refactor mode; no copied text; no new action row | |
| T4 | Miner: `scripts/mine.mjs`, redaction, wiring, tests | scripts/mine.mjs, scripts/lib/ (redact, digest helpers as needed), scripts/pdz.mjs, tests/mine.test.mjs | T1 | tests/mine.test.mjs with made-up JSONL only | `mine`, `lint` and `install <id>` work and refuse what spec 0004 says they refuse | |
| T5 | Tracker prose for both modes | skills/pdz-leading, pdz-cooking (step 11.3), pdz-ticketing, pdz-planning, pdz-setup, pdz-shipping as needed | T2 | skill-check | every skill uses `pdz track status` in both modes, "done" moves into the task's pull request, GitHub is used only when config says so or the user asks, and `pdz-setup` switches the mode | |
| T6 | `pdz-improving` skill and the `improve` action | skills/pdz-improving/, skills/actions.json, agents/ if needed | T4 | skill-check | the skill owns `improve`; the row is added in this pull request, since `skill-check` fails an action with no owner | |
| T7 | Release docs | README.md, CHANGELOG.md, docs/releases/v0.3.0.md, tests/triggers/requests.json, AGENTS.md, docs/architecture/overview.md, plans/v0.3.0/plan.md | T2 to T6 | npm run check, install into an empty home | every document names what ships; near-miss rows exist for architecture vs reviewing vs researching and improving vs researching | |

T2, T3 and T4 share no file and run at the same time after T1. T5 follows T2 and T6 follows T4; T5 and T6 share no file. T7 is last.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| Changing the default tracker breaks a repo that had no key | repo-check warns; the gate test with only the old key fails | set `"tracker": "github"` in that repo's config |
| In-progress read from git is wrong (a stale worktree) | `track check` lists a worktree whose task is done | remove the worktree |
| The miner leaks a secret or private word into a digest | redaction tests with made-up secrets; `private-check` on every draft | delete the output folder; it is outside every repo |
| Text in a transcript acts as an instruction | `lint` refuses URLs and shell lines; the data block is fenced; the owner reads every diff | refuse the install; nothing is installed without the approved hash |
| Learned skills are plausible and useless | the 3 sessions on 2 days gate; evals; deprecation after 20 sessions with no trigger | deprecate in the ledger |
| Pattern text is too close to a source | review reads each index row; no pasted text | rewrite the row |
| `improve` row cannot land before its owner exists | `skill-check` reports "has no owner" | T6 adds row and skill together |

## Release check

| Check | How |
|---|---|
| files mode end to end | in an empty repo with no config: plan, worktree, pull request, `track status` shows in progress then done |
| old key still blocks | a config with only `"tracking": true` is refused by the merge gate without "Closes #n" |
| github mode unchanged | `track sync` on this plan creates issues once; `release` is refused while a task is open |
| mine on made-up logs | run `mine` on a fixture folder; output only under the harness home; a path inside a work tree is refused |
| install ledger | `install <id>` with the approved hash writes one user skill and a ledger row; a `pdz-*` name and an existing folder are refused |
| install the release | the npx line into an empty home, then list skills, agents and `improve` |
