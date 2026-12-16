---
title: v0.3.0, patterns, learning from history and files-first tracking
status: done
release: v0.3.0
created: 2026-12-15
updated: 2026-12-16
specs: [0001, 0003, 0004]
decisions: [0005, 0007]
---

# v0.3.0: patterns, learning from history and files-first tracking

Goal: choose designs from a need and refactor in safe slices; turn the owner's repeated flows into reviewed skills; and let a repo track work in its plan and git with no GitHub issues. Research: [research.md](research.md). v0.2.1 (the Windows worktree fix) ships alone before this release.

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | This contract: specs, decision 0007, plan, research, log rows | docs/specs/0001, 0003, 0004, docs/decisions/0005, 0007, log.md, plans/v0.3.0/ | - | npm run check | merged | #36 |
| T2 | Tracker scripts: `tracker` setting, `track`, merge gate, repo-check, configs | scripts/lib/settings.mjs, scripts/track.mjs, scripts/merge-gate.mjs, scripts/repo-check.mjs (the check near line 513 reads `config.tracking` directly), .pdz/config.json (replace `tracking` with `"tracker": "github"`; no old key is left), skills/pdz-setup/assets/pdz-config.json, tests/track.test.mjs, tests/merge-gate.test.mjs, tests/repo-check.test.mjs | T1 | the three test files, with cases for `"Github"`, `tracker: true`, `tracking: "true"`, the keys disagreeing (error), the keys agreeing (allowed), an old-key-only config still blocking without "Closes #n", and a missing config meaning files; `track move` refusing in-progress, review and blocked in files mode and taking a task id; derivation precedence merged, then open, then worktree or branch, then todo; a closed unmerged pull request not counting as done; a merged pull request into a non-default base not counting as done; a failed default-branch lookup (`gh repo view`) giving "unknown" and "cannot verify", never a guess of `main`; "unknown" and "cannot verify" without `gh` or when a per-task query returns exactly 100 rows (the limit used); `t1` never matching `t10`; a stale worktree listed by `check` | `trackerOf` is strict and fails closed in `merge-gate`, `track` and `repo-check`; a merged pull request counts as done only when its base is the default branch (read with `gh repo view --json defaultBranchRef`, a failed lookup is "cannot verify"); each per-task query uses `--limit 100` and exactly 100 rows is "cannot verify"; `sync`, `labels` and `board` refuse in files mode; `status` derives in progress, review and done from branches, worktrees and `gh pr list` filtered by the task id rule (no registry; one machine; "unknown" without `gh`); `parsePlan` accepts an optional `Note` column before Status; `check` compares done-ness only; `track check` and `track release` compare the plan's marks with the derived state; `repo-check` warns about the old key | #37 |
| T2b | Sync keeps rows already marked done | scripts/track.mjs, tests/track.test.mjs | T2 | tests/track.test.mjs | story 12 of spec 0003, issue #47 | #47 |
| T3 | Patterns: `pdz-architecture` Refactor mode, migration stage, fit check, references | skills/pdz-architecture/ (SKILL.md, references/pattern-index.md, fit-check.md, refactor-migration.md), scripts/skill-check.mjs, tests/checks.test.mjs | T1 | skill-check, checks.test.mjs: every pattern-index row has an https link, and every description carries "Not for" | the skill offers a fit check and a Refactor mode; no copied text; no new action row | #38 |
| T4 | Miner: `scripts/mine.mjs` (subcommands `mine`, `lint`, `install`, `purge`), redaction, ledger cap, path checks, wiring, tests that build fake secrets at run time (the style of tests/checks.test.mjs) so `private-check` does not match them | scripts/mine.mjs, scripts/lib/ (redact, digest helpers as needed), scripts/pdz.mjs, tests/mine.test.mjs | T1 | tests/mine.test.mjs with made-up JSONL only | `mine`, `lint` and `install <id>` work and refuse what spec 0004 says they refuse | #39 |
| T5 | Tracker prose for both modes | skills/pdz-leading, pdz-cooking, pdz-ticketing (its precondition reads `trackerOf`), pdz-planning (writes the plan-update pull request), pdz-setup, pdz-shipping | T2 | skill-check | the exact places, `pdz-cooking`: step 11.3 (about line 135), the `track move` step (about line 49) and `Closes #n` (about line 98), which applies only in `github` mode; `pdz-leading`: about lines 34, 48, 60, 73 (`Closes #<n>` applies only in `github` mode), 75 and 94 (tracking on and off wording, `track move`, the log row); `pdz-planning`: about line 32 (config key), the plan-update branch made with `git switch -c plan/<version>` (not `worktree create`), about line 97, the new plan-update pull request duty, the Status and Issue columns; `pdz-shipping` (required): about lines 56 and 68, `track release` runs in both modes and waits for the plan-update pull request, and a new release step runs `gh repo edit` for the repository description and topics with the text taken from the release notes; `pdz-setup`: about lines 99 to 106; `pdz-ticketing`: about line 25. Every skill uses `pdz track status` in both modes, a task's pull request never edits the plan, step 11.3 of `pdz-cooking` reports the merge to the lead, and the lead asks `pdz-planning` for one plan-update pull request per wave, GitHub is used only when config says so or the user asks, and `pdz-setup` switches the mode | #40 |
| T6 | `pdz-improving` skill and the `improve` action | skills/pdz-improving/, skills/actions.json, agents/ if needed | T4 | skill-check | the skill owns `improve`; the row is added in this pull request, since `skill-check` fails an action with no owner; spec 0001's owner table and `skills/actions.json` list the same actions | #41 |
| T7 | Release docs | README.md, CHANGELOG.md, docs/releases/v0.3.0.md, tests/triggers/requests.json, AGENTS.md, docs/architecture/overview.md, and the text for the repository description and topics, which goes in the release notes (pdz-shipping applies it, see T5). README: intro, skill table (files by default with GitHub on request, the fit check and Refactor mode in `pdz-architecture`, new `pdz-improving`) and the commands table (adds `mine` and its subcommands) | T2, T3, T4, T5, T6 | npm run check, install into an empty home | every document names what ships; near-miss rows exist for architecture vs reviewing vs researching and improving vs researching | #42 |

T2, T3 and T4 share no file and run at the same time after T1. Task pull requests never edit this file: marks are written by `pdz-planning` in one plan-update pull request after each wave, so this file is not a point of contention. T5 follows T2 and T6 follows T4; T5 and T6 share no file. T7 is last. v0.3.0 itself runs in `github` mode, so plan-mark lines and the plan-update pull request do not apply to it: only issue numbers (written by pdz-ticketing in the plan sync pull request, which is the same kind of pull request as the plan-update one and carries `no-issue`) and the front matter status change in this file.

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
| strict setting | `"Github"`, `tracker: true`, `tracking: "true"` and disagreeing keys stop `merge-gate`, `track` and `repo-check`; agreeing keys and a missing config pass |
| plan marks | after a wave merges, `track check` reports no row out of step once the plan-update pull request lands; `track release` refuses before |
| repository description | pdz-shipping runs `gh repo edit` at release, with the text from the release notes, so the description and topics mention files-or-GitHub tracking, design-pattern fit checks, self-improvement and the new skill count (the text before v0.3.0 says "14 skills, 3 agents and checking scripts that take coding work from spec to tested release: one lead agent, workers and fresh reviewers, work tracked in GitHub. For Claude Code, Codex and other coding agents.") |
| mine on made-up logs | run `mine` on a fixture folder; output only under the harness home; a path inside a work tree is refused |
| install ledger (kept under the harness home in `improve/`) | `install <id>` with the approved hash writes one user skill and a ledger row; a `pdz-*` name and an existing folder are refused |
| install the release | the npx line into an empty home, then list skills, agents and `improve` |
