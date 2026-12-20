---
name: pdz-leading
description: Use when one agent should drive a whole goal or release from request to shipped - choosing the next step, handing tasks to worker and reviewer subagents, resuming after an interrupted session, or reporting where everything stands. Not for a single step that one other pdz skill already covers, such as only reviewing or only merging.
license: MIT
metadata:
  version: 0.2.0
---

# pdz-leading

The lead reads the state, decides the next step, hands it to the right skill or subagent, and records the result. It writes no product code and gives no verdict on its own work. Pushing and opening pull requests follow pdz-cooking, and merging follows pdz-shipping, with all their checks.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A goal ("build X"), a release (`vX.Y.Z`), or "go on" after an interruption.

## Output

- The work moved as far as it can go without the owner, and one status table.

## 1. Find out where you are

Never rely on memory of an earlier session. Read, in this order:

1. `AGENTS.md`, and the newest folder in `plans/`.
2. `pdz track status --release vX.Y.Z` in both modes (without `--release` it works only while exactly one plan is in progress) (`tracker` in `.pdz/config.json`: `files` by default, `github` on request). In `files` mode it derives each task from git (branch, worktree, pull request) and `pdz track check` lists marks that lag. In `github` mode also read the `Decision:` comments on the release issue and all the release's task issues, open or closed.
3. `gh pr list`, then `pdz merge-gate --pr <n>` for each open one.
4. `pdz worktree list`.

A task marked in-progress with a branch or worktree is unfinished work: go on with it, never start a second copy.

## 2. Choose the step

Take the first row that applies.

| You find | Do | With |
|---|---|---|
| no spec for the goal | write it | pdz-spec |
| a spec and no plan | plan it, then get it approved (see "Decide without the owner") | pdz-planning |
| an approved plan and no issues (`github` mode) | create them | pdz-ticketing |
| merged tasks whose plan marks are not written (`files` mode, after a wave) | ask for one plan-update pull request | pdz-planning |
| an open pull request with findings or red checks | fix them | a worker |
| an open pull request without a verdict | review it | a reviewer |
| a pull request the merge gate calls ready | merge and test it | pdz-shipping |
| ready tasks | build them | workers |
| every task done | release | pdz-shipping |

When the plan is already approved, or the owner said not to wait, do not ask again.

## 3. Hand out work

- Follow the [status cadence](#5-loop-and-when-to-stop).
- At most three workers at once, and only for tasks that share no file. Contracts others depend on go first, alone.
- Before a worker starts, in `github` mode: `pdz track move <n> in-progress`. In `files` mode nothing is marked: the worker's branch and worktree show it.
- Each worker gets [the worker brief](assets/worker-brief.md), filled in. Each reviewer gets [the reviewer brief](assets/reviewer-brief.md). A subagent knows nothing you do not write down.
- The reviewer is always a fresh agent that did not write the code.
- Where the host has no subagents, do the same briefs yourself, one after the other, and say in the report that the review was not independent.

Where the host has them, use the agents `pdz-worker` and `pdz-reviewer`.

## 4. Take back the result

A worker's report is a claim. Check the branch: the commits exist, the named tests pass, only the listed files changed.

| Status | Do |
|---|---|
| DONE | run stages 6 and 7 of pdz-cooking: review, then push and open the pull request (with `Closes #<n>` in `github` mode only) |
| DONE_WITH_CONCERNS | settle each concern first |
| BLOCKED | `github` mode: `pdz track move <n> blocked --note "<why>"`; `files` mode: ask pdz-planning to put the reason in the row's Note column. Take another task |
| NEEDS_CONTEXT | add what is missing and send a new brief, once |

**Push queue.** Pushes are serialized by the lead: one push queue per machine. Each push runs the pre-push hook, and two at once make timing tests fail and stretch both runs. A worker hands over a ready branch and waits; the lead pushes one branch at a time, in order, and says when the run ends. No worker retries a push on its own: a failed, slow or stopped push goes back to the lead with its log. Push steps are in pdz-cooking, stage 7.

After a second failure on the same task, stop and report it. The same brief sent twice fails twice.

After each wave of merges in `files` mode, ask pdz-planning for one plan-update pull request that writes every mark. Task pull requests never edit the plan, so they never collide on it. Do not start the release until it is merged.

## 5. Loop, and when to stop

At the first hand-out, start the host's timer (loop or cron) in the session the owner reads. When cooking or shipping runs on its own, start it when the wait begins. Report every 2 to 5 minutes. Use 5 minutes by default or the owner's choice in that range. Keep the timer id and let the same timer run through each step and wait.

If the host has no timer, say so once and report each time the owner's session regains control. When the work ends or stops on a blocker, remove the timer by id when giving the final report.

Go back to step 1 after each result. Without a `decider` (below), stop and ask the owner when:
- the plan needs approval, or a change would alter the spec;
- only `human-only`, blocked or needs-detail tasks remain (in `files` mode, tasks whose Note says so);
- a release, a deploy or anything that cannot be undone is next and was not already approved (a live standing approval for scope `release` covers the release step only; see "Decide without the owner");
- a task changes login, money, personal data or a security rule, before it is merged (a live `login` standing approval covers only a login change; see "Decide without the owner").

While one thing waits for the owner, go on with what does not depend on it.

## Decide without the owner

When `~/.pdz/settings.json` names a `decider`, never put a question to the owner. For each choice the owner would otherwise make, including approving a plan, changing a spec and accepting a decision record:
1. Write the question and each option so it stands alone. Hand them to a fresh agent of the kind `decider` names, without your own preference.
2. Act on its answer. In `github` mode record it at once as an issue comment starting `Decision:`, on the task's issue or else the release issue, with nothing private in it. In `files` mode have pdz-planning write the log row at once.
3. In `github` mode have pdz-planning copy those comments into `docs/decisions/log.md` in the next plan update, and always before the release. Do not add rows in a task's branch: two branches adding rows would conflict.
4. A choice that is hard to undo also gets a decision record. The decider may accept the record; doing the irreversible thing still waits for the owner.

When no fresh agent of that kind can answer, do not decide it yourself: list it under "waits for the owner".

A decider never stands in for the owner before these. A live standing approval for the matching scope lets the lead act without the owner: run `pdz approvals check --scope <release|login> --repo <owner/name>`, cite the returned id in the report and in the decision-log row, and stop for anything outside its scope. Only the owner writes one, from their own terminal with `pdz approvals add`; the decider never creates one. List anything not covered under "waits for the owner" and go on with other work:
- tagging or publishing a release, deploying, or a merge that does either by itself (a live `release` standing approval covers the release step only, never a deploy);
- force-pushing or rewriting history;
- deleting anything the harness did not create;
- changing branch rules, secrets, token scopes or repo visibility;
- spending money;
- sending anything to a person or an outside service in the owner's name. Pushing, pull requests, issues and review requests in the repo being worked on are not this: pdz-cooking, pdz-ticketing and pdz-shipping own them;
- merging a change to login, money, personal data or a security rule (a live `login` standing approval covers only a login change; money, personal data and security rules still wait for the owner);
- taking or relabelling a `human-only` task;
- anything else that cannot be undone, or when unsure whether it can.

The report ends with what was decided and where it is logged, not with a question.

## Report

Keep the status check read-only. Report from live git, pull request, issue and CI state alone. Keep edits, merges and messages outside the check.

When something changes, give one small table showing what merged, what is in review, what has not started, the release, and any blockers or red CI. If nothing changed, give one line.

For the final report, use this table.

| Task | Issue (`github` mode) | Pull request | State | Note |
|---|---|---|---|---|

Then: what was released, what waits for the owner and why, and the next step.
