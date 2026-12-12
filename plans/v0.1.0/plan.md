---
title: v0.1.0, the core loop
status: proposed
release: v0.1.0
created: 2026-12-12
updated: 2026-12-12
specs: [0001, 0002]
decisions: [0001, 0002, 0003, 0004]
---

# v0.1.0: the core loop

Built on [what we learned](./research.md).

Goal: one real bug in a real project goes from plan to released and tested through our own skills, in both tools.

## Two releases

| Release | Skills | Why this order |
|---|---|---|
| v0.1.0 | setup, spec, planning, cooking, reviewing, shipping | The shortest path from an idea to a tested release |
| v0.2.0 | understanding, researching, architecture, ticketing, debugging, testing, docs | Each one feeds the loop, so the loop must work first. Planned in its own folder when v0.1.0 is out |

Until v0.2.0, the core skills carry a short version of what is missing. For example, cooking proves a cause before it fixes a bug.

## Phases

| # | Phase | Result | Done when |
|---|---|---|---|
| 1 | The repo follows its own standard | folders, AGENTS.md, templates, hooks, CI, branch rules, licence | CI is green; a planted secret, a planted private path and a bad commit message are each refused |
| 2 | Shared scripts | the six scripts below, with tests | tests pass on Windows and Linux; each script has a test for what it must refuse |
| 3 | Reading page | one template, one publishing step, one page check | a spec turns into a page that passes the check in light, dark and phone width, and into a plain HTML file |
| 4 | Setup, spec and planning | three skills with templates | run on an empty folder, a docs-only repo and an existing app; the existing app keeps its own files |
| 5 | Cooking, reviewing and shipping | three skills with templates | see the trial runs |
| 6 | Both tools | install, upgrade and uninstall, and trigger tests | each tool lists every skill; a folder we did not install is never touched; 95% of the test requests pick the right one |
| 7 | Trials | three trial runs | all three pass, then v0.1.0 is released and installed from the release |

Trial runs:

1. A small scratch repo: two tasks at once, two worktrees, two pull requests, both merged, no worktree left.
2. The same repo with a planted bug: the review finds it on the right line, the merge gate refuses, the fix passes.
3. A real defect in a real project: two downloads that run at once can delete each other's temporary file.

## Shared scripts

| Script | Says yes only when | Exit codes |
|---|---|---|
| `merge-gate` | see "When a merge is allowed" | 0 ready, 1 blocked with reasons, 2 unfinished |
| `repo-check` | every required item of spec 0002 is there | 0, 1 with the list |
| `worktree` | creating: the base is fetched first, and the folder is written to a list of folders we made. Removing: the real path is on that list and inside the worktree folder, no other task uses it, its pull request is merged, and nothing is uncommitted. The folder must still belong to the same repo and branch as when it was made. Ignored files stop the removal unless the repo lists them as safe to delete, such as build output | 0, 1 refused with the reason |
| `post-review` | every line comment points to a line of the change; other findings go into the summary | 0, 1 |
| `skill-check` | names, sizes and links are right, and each action in the owner table, such as `merge` or `create-issue`, is declared in the front matter of exactly one skill | 0, 1 |
| `private-check` | no secret, home folder, private address or denied word is in the files or the commits | 0, 1 |

`repo-check` proves that a thing exists and runs, not that it is good. What needs judgement is listed as "to review", with the name of the reviewer and the commit once someone has judged it.

Words that are private, the commit trailer and the footer line come from a settings file in the user's home folder, never from this repo.

## When a merge is allowed

| Question | Rule |
|---|---|
| Which jobs must pass? | The repo names them in `.pdz/config.json`. A missing job, or an empty list, blocks. A skipped job passes only when the repo says why it may be skipped. The gate does not wait for itself |
| No CI yet? | Blocked. `pdz-setup` adds it first. There is no exception |
| Logs cannot be read, or a fork waits for permission? | Blocked, with the exact step a person must take |
| Which code was judged? | The verdict and the tests belong to one commit and one state of main. When either moves, both are done again. The merge command names the tested commit, so GitHub refuses if a new one arrived, and main is compared once more just before |
| Who approves? | Three separate answers: our agent's verdict (always), a person (when the repo requires one), the review bot (when the repo names one). A solo owner needs no second person, because nobody can approve their own pull request |
| The bot does not answer? | Ask once more after 15 minutes. After 30 minutes: "no answer from the bot", and the owner decides. Silence is never a yes |

Pull requests from several tasks are merged one at a time. Each one is brought up to date with main and tested again before its turn.

## How cooking works

| Stage | Needs | Leaves |
|---|---|---|
| 1. Context | a plan file, or a task to look one up for. Open questions are researched first | the facts it relies on, each with its source |
| 2. Plan | context | a plan file. If none exists it calls spec and planning first |
| 3. Split | plan | a list of tasks, what each one needs from another, and which ones share files. Those run one after the other |
| 4. Build | one task | code and tests in its own worktree, small commits. At most three worktrees at once |
| 5. Prove | code | every test on the test map, run on the own computer, and a live run through the real interface |
| 6. Self-review | a change that passes | a verdict from `pdz-reviewing`, given by a fresh agent that did not write the code |
| 7. Pull request | an approved change | a pull request from the template. Work never goes to main directly |
| 8. Checks and reviewers | an open pull request | every job and log read, and the review bot asked when the repo names one |
| 9. Fix loop | comments | one answer and one resolved thread per comment, then back to stage 5 |
| 10. Hand over | `merge-gate` says ready | `pdz-shipping` merges, tests the merged or deployed version, and gives back a pass/fail table |
| 11. Clean up | a merge that passed its test | the worktree and its branch are removed |

**Small changes** skip the plan file when they touch no behaviour, no dependency, no CI file, no setting and no saved data, such as a typo or a doc fix: the pull request text is the plan. They still get the checks, the review and the merge gate.

The loop goes on until it passes. It stops and reports when the same finding survives three fixes, or when the fix would change the spec.

## What a review looks like

Summary: what changed and why, how it was checked, the verdict (ready, must fix, could not verify), a table of findings by severity, and what was not checked.

Each comment sits on its line and has: severity, problem, when it happens, cause, proposed fix, and the test that would catch it. A finding must say how to make the problem happen, or which rule it breaks. One that belongs to no changed line, such as a missing test or a removed safeguard, goes into the summary and can still block. A second agent tries to disprove each serious finding before it is posted. After a fix, only the new change and the old findings are checked again.

## Tests of the skills

| Test | When |
|---|---|
| Scripts, `skill-check`, `private-check` | on commit and in CI |
| Page check | in CI |
| 20 requests per skill, half of them near misses, in both tools | before a release, because it needs a model and costs tokens |
| The same task with and without the skill | before a release. A skill that does not do better is changed or removed |

## Risks

| Risk | What we do |
|---|---|
| Codex may not follow linked folders on Windows | test it in phase 6 first; copy the folders if it fails |
| The form of one review with several line comments is not confirmed by the documentation we read | try it on the scratch repo before writing the review format |
| Too strict a log reader blocks good work | a repo can list known lines, each with a reason and an end date |
| Skills get long | 300 lines at most; details go to `references/` |
| Removing a worktree fails on Windows while a program holds a file | try again for a few seconds, then report the folder; never force |

## Undo

Installing writes down every folder it adds and its version. If a `pdz-*` folder exists that we did not add, it stops. An upgrade replaces only what is on that list, and stops when a file was changed by hand. Uninstalling removes only what is on that list, and removes a link without touching the folder behind it. `pdz-setup` works on a branch, so its change to a repo is undone by closing the pull request.
