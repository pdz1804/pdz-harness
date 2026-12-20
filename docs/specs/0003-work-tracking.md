---
id: 0003
title: Work tracked on GitHub, led by one agent, in any coding agent
status: proposed
version: 1.5
created: 2026-12-15
updated: 2026-12-20
target_release: v0.2.0, v0.3.0, v0.4.0 and v0.5.0
---

# Work tracked on GitHub, led by one agent, in any coding agent

There are two tracker modes, set by `tracker` in `.pdz/config.json`: `files` (the default) keeps a task's status in the plan and in git, and `github` keeps it in issues. Stories 1 to 9 and 13 to 17 describe the `github` mode; story 18 states how a release preparation pull request meets the linked-issue rule in `github` mode, and that in `files` mode it has no closing line. Stories 10 to 12 describe `files`, and the switch between them.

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
| 3 | stop two agents taking the same task | taking a taken, waiting or person-only task is refused (`github` mode only; in `files` mode the lead assigns tasks and no guard exists) |
| 4 | trace a merged change back to its promise | a pull request without a linked issue is refused where the tracker is `github`, including a config that has only the old `tracking: true` key |
| 5 | trust that "released" means finished | a release is refused while a task is open; afterwards the milestone is closed |
| 6 | notice when records drift | one command lists each record somebody forgot |
| 7 | have a board and views without keeping them by hand | one command creates them and copies the state from the issues |
| 8 | hand a whole goal to one lead agent | it reads the state, gives tasks to workers and a fresh reviewer, and stops where only I may decide |
| 9 | install with one command | `npx` on any of the three systems puts the skills and agents in place |
| 10 | keep using repos that do not use issues | with `tracker: "files"` (or no setting) no skill needs GitHub issues, labels or a board; `sync`, `labels` and `board` refuse with a message that says so |
| 11 | see where the work stands without issues | `status` reads the plan's Status column and corrects it from git, in this order: a merged pull request from the task's branch into the default branch means done, an open one means in review, a worktree or branch means in progress, else todo; a closed pull request that was not merged does not count as done. Between a merge and the plan-update pull request `track check` lists exactly the merged tasks whose marks are not written, and after it lists none; `check` also lists a worktree whose task is already done and a task marked done that has no merged pull request into the default branch; `track release` passes only once the marks match. Where a state cannot be read (no `gh`, a shallow clone, a plan not yet committed, a merge with no merge time, or a query cut at its limit) the state is "unknown" and `check` and `release` say "cannot verify", not "disagree" |
| 12 | switch between the two modes | one setting changes the mode; a wrong value stops the tools instead of picking a mode; the old `tracking` key still works until it is removed, and `repo-check` warns about it; moving a plan to `github` with `sync` keeps rows already done as they are |
| 13 | see the state of a release on its milestone page | `pdz track publish vX.Y.Z` writes a table between `<!-- pdz-status:start -->` and `<!-- pdz-status:end -->` in the milestone description and keeps the other text. Columns: task id and title (from the committed plan, markdown and `@` escaped), issue, pull request, state; no other free text, never an issue or pull request title. Only tasks that have an issue are listed: a plan row without one (for example marked done before `sync`, or not yet synced) is left out. With no version it covers every open milestone named `vX.Y.Z`, skips one whose plan is not on the checked-out branch and exits 0; with a version and no plan it refuses. `--dry-run` prints and writes nothing. In `files` mode it is refused |
| 14 | read each task's state at a glance | each task has one state, the first that applies: (1) its issue is closed: merged when a merged pull request closed it, else closed; (2) an open pull request that counts (story 15) links it, by a closing keyword or by `Refs` or `Part of` (which leaves the issue open): the newest trusted agent verdict on the head commit decides, where none, or only one on an older commit, is waiting for review, `must-fix` and `cannot-verify` are must fix, and `ready` is ready to merge; (3) blocked: it has the `status:blocked` label or a dependency that is still open; (4) needs detail: `status:needs-detail`; (5) in progress: `status:in-progress`; (6) human: the `human-only` label; (7) otherwise ready |
| 15 | trust the sources of the milestone table | an open pull request counts only when its branch is in the same repository and it links the issue with `Closes`, `Fixes`, `Resolves`, `Refs` or `Part of` followed by `#<number>` in the body (case-insensitive, not in code spans or fences) or a closing reference to an issue in this repository; a `Refs` or `Part of` link puts the task in review without closing the issue, and a cross-repository reference does not count. A merged pull request can count once it closes a tracked issue. A verdict requires `reviewer=agent` and comes from an account in `trustedReviewers` or a PR author with `OWNER`, `MEMBER` or `COLLABORATOR` association. Dismissed and pending reviews are ignored. When a task has no issue number in the plan, a marker only counts on an issue assigned to the same release milestone |
| 16 | know when the page last changed | it says `updated YYYY-MM-DD HH:mm (UTC+hh:mm)` in the zone set by `timezone` in `.pdz/config.json` (an IANA name), labelled UTC when unset; an unknown zone is an error. The description is written only when the table differs, so the time means "last change". A query that returns its limit is an error, never a partial table |
| 17 | have the page change by itself | in a tracked repo, `status.yml` publishes on relevant issue, pull request, milestone and trusted PR comment events, after successful same-repo `pull_request_review` signal runs, on a half-hour schedule, and on manual dispatch |
| 18 | prepare a release without a closing issue that the release must wait for | in `github` mode, a release preparation pull request meets the linked-issue rule by being a plan task that closes its task issue, by linking an issue with `Closes`, `Fixes`, `Resolves`, `Refs` or `Part of` followed by `#<number>` in the body (story 15), or by carrying the `no-issue` label from `pdz track labels`; it never closes the release issue, because a `Part of #N` mention is not a closing reference and `track release --close` closes the release issue after the tag; in `files` mode it has no closing line |

## Not in scope

- Trackers other than GitHub and the plan files.
- Recreating issues for work merged before tracking was turned on.
- Updating the project board from GitHub Actions: it needs an owner token. The board stays a copy refreshed by command.
- Native plugin manifests for agents other than Claude Code. They read the shared skills folder, and a manifest nobody tested is worse than none.

## Constraints

- In `files` mode only `pdz-planning` writes a task's mark in the plan. A task's pull request never edits `plans/<release>/plan.md`; the lead asks `pdz-planning` for one plan-update pull request after each wave.
- In `files` mode `track move` takes a task id (for example `T2`), not an issue number, and refuses `in-progress`, `review` and `blocked`: they are derived and never written. `todo` and `done` are written only in `pdz-planning`'s plan-update pull request (`move ... done` runs there). A task that needs detail or is blocked shows it in a `Note` text on its plan row, written by `pdz-planning`; it is not a state. `Note` is an optional column of the plan table, placed before Status.
- `track check` compares done-ness only: the plan holds `todo` and `done`, so a derived in-progress or review never disagrees with `todo`. It also lists a worktree whose task already derives as done (a stale worktree).
- The plan-update pull request's branch is named `plan/<version>` and is made with plain `git switch -c plan/<version>`, not `worktree create`, because worktree names cannot carry dots. It never matches the `task/<id>` rule. In `github` mode the plan sync pull request is the same kind of pull request and also carries `no-issue`.
- A plan-update pull request is not a task: in `files` mode it has no closing line, and in `github` mode it carries the `no-issue` label. A release preparation pull request follows the same rule: in `github` mode it carries `no-issue` or is itself a plan task that closes its task issue, and it never closes the release issue.
- A task's branch is any `task/<name>` where `<name>` equals the lowercase task id or starts with `<id>-`, so `t1` never matches `t10`. When two plan ids both match a name (`T1` and `T1-fix` for `task/t1-fix-login`), the longest matching id owns the branch, its pull request and its worktree. Nothing is read from the worktree registry, because `worktree remove` deletes its entry once a task merges. Branches come from `git branch --list "task/*"`, worktrees from `git worktree list`, and pull requests from one search per state for all task branches, `gh pr list --state merged --search "head:task/" --json number,headRefName,baseRefName --limit 100` (and `--state open` for review), where the search matches loosely so each result is still filtered locally by that rule, which also finds a deleted branch. The query also asks for `mergedAt`. One search per state rather than one per task keeps the search API calls constant however many tasks the plan has. A merged pull request counts as done only when its `baseRefName` is the default branch and it was merged at or after the commit that first added the plan file (`git log --diff-filter=A` on the plan, oldest result), because task ids restart each release and an older `task/t1-...` must not mark this release's T1 done. A shallow clone, a plan with no commit yet, a failed git call or a merged pull request with no merge time gives "unknown", never done. The default branch is read with `gh repo view --json defaultBranchRef`; if that lookup fails the state is "unknown" and `check` and `release` say "cannot verify" (fail closed), never a guess of `main`. If a query returns exactly 100 rows it may be cut short, so the state is "unknown" and `check` and `release` say "cannot verify", as when `gh` is missing. The one search per state covers every `task/` branch in the repository across releases, so merged task pull requests from earlier releases count toward the 100-row cap and can make this release's states "unknown" too. An open follow-up pull request `task/<id>-fix` after the task merged does not change a done task; this is accepted.
- `track status`, `check` and `move` take `--release vX.Y.Z`, and `release` takes the version as its argument or the same option. Without it the one plan whose front matter says `in-progress` is used; with none or two the command refuses and asks for `--release`.
- In `files` mode `track move <id> done` is accepted only when the task is derived as done; it refuses a task with no merged pull request into the default branch, and an unknown state.
- `track sync` in `github` mode keeps a row already marked done as it is, and warns when such a row still has an open issue (`task T1 is marked done but #n is open: close it`).
- The git facts are read on one machine: another computer's worktree is invisible, and without `gh` a review or a merge cannot be seen, so `status` prints "review unknown" there.
- The setting is strict: `tracker` is exactly `files` or `github`, `tracking` is a boolean, two keys that disagree are an error, and an error stops `merge-gate`, `track` and `repo-check`.
- No packages: scripts use Node built-ins and `gh` (decision 0003).
- Issue text is public in a public repo and never passes a commit hook, so it is checked before it is sent.
- No tool attribution in issues, labels or comments.
- A project board needs a token permission that only the owner can grant.
- `status.yml` checks out only the default branch with `persist-credentials: false`. No event text is interpolated into `run:`. In a downstream repo it fetches the public harness anonymously into runner temp at the full commit SHA in `PDZ_HARNESS_SHA`.
- A review event would run the pull request's own workflow file, so `status-signal.yml` has `permissions: {}`, no checkout and one echo step.
- The `status.yml` publish job has `contents: read`, `pull-requests: read` and `issues: write`. Workflow-level permissions are empty. One repository-wide concurrency group orders publish jobs with `cancel-in-progress: false`. The next event, schedule, or manual run can refresh open milestones after a pending job is replaced.
- The status workflows' jobs on a pull request count in the merge gate like any other; the gate is not changed to skip them. Each flagged trigger has a zizmor ignore with its reason, judged by a security review, and the copy shipped as a skill asset is scanned too.
- `publish` and `merge-gate` read the verdict marker with the same code (`scripts/lib/verdict.mjs`).
- `publish` does not replace `track move <n> in-progress`: marking started work stays the one step an agent does itself.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-15 | First version |
| 1.1 | 2026-12-15 | Two tracker modes: `files` by default and `github` on request (decision 0007); story 10 reworded, stories 11 and 12 added; plan marks written only by `pdz-planning`; strict setting |
| 1.2 | 2026-12-16 | `status` counts a merged pull request as done only when its base is the default branch (found with `gh repo view`; a failed lookup is "cannot verify"); one query per task with a 100-row limit, and exactly 100 rows is "cannot verify" |
| 1.3 | 2026-12-16 | Shipped behaviour written down: the longest plan id owns a branch; a merge counts only at or after the commit that first added the plan, else "unknown"; `mergedAt` is queried; `--release` on `status`, `check`, `move` and `release`; `move done` needs derived done; `sync` keeps done rows and warns on an open issue; story 11 names the stale-worktree and unmerged-done checks |
| 1.4 | 2026-12-17 | v0.4.0: stories 13 to 17, `track publish` writes a live status table on the milestone page, run by GitHub workflows |
| 1.5 | 2026-12-20 | v0.5.0: story 18, the release preparation pull request carries `no-issue` or is a plan task |
