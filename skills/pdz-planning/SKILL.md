---
name: pdz-planning
description: Use when a spec or a clear request needs a build plan - which release it goes in, the tasks and their order, the tests, the risks - or when hard-to-undo choices need a decision record, or when a plan's status must be brought up to date. Writes plans/vX.Y.Z/ and docs/decisions/. Not for deciding what to build (pdz-spec) or writing the code (pdz-cooking).
license: MIT
metadata:
  owns: plan decision
  version: 0.1.0
---

# pdz-planning

Says **how** and **when** something gets built. A plan is short, checkable and kept true while work moves.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- One or more specs with status `proposed`. For a small request with no spec, the request itself.
- The repo: `AGENTS.md`, `docs/architecture/`, `docs/decisions/`, the code, and the latest release.

## Output

- `plans/vX.Y.Z/plan.md`, from [the plan template](assets/plan.md). Its front matter: `title`, `status`, `release`, `created`, `updated`, `specs`, `decisions`.
- `plans/vX.Y.Z/research.md` when the plan needed research: each finding with its source.
- `docs/decisions/NNNN-title.md` for each hard-to-undo choice, from [the decision template](assets/decision.md).
- When `tracker` in `.pdz/config.json` is `"github"` (`"files"` is the default), a plan that pdz-ticketing can turn into issues. The old `tracking` key is legacy: `repo-check` warns about it.
- In `files` mode, one plan-update pull request after each wave (see "Plan update").
- A row in `docs/decisions/log.md` for each choice made for the owner: date, work, question, decision, reason, decided by (owner or decider), how to undo.
- A reading page of the plan (see "Reading page" below).

## Stages

### 1. Which release

- Find the current version: the latest tag (`git describe --tags --abbrev=0`), the newest `docs/releases/` file, or the package version.
- Choose the next version:
  - **patch** for fixes only;
  - **minor** for new features;
  - **major** for a breaking change to a public contract.
- If a folder for that release exists, add to it rather than making a second plan.

### 2. Research what is open

- List what you do not know yet that the plan depends on: library behaviour, limits, prices, an API's real answers.
- Find out from current docs, the source, or a small experiment. A question that needs several sources goes to pdz-researching, and its report becomes `research.md`; while that skill is not installed, research it here.
- Write each finding in `research.md` with its link or command, and mark what is proven and what is assumed.

### 3. Decisions

- A choice needs a decision record when it is hard to undo, or when people would argue about it later: storage, framework, a public format, a security model, a dependency.
- Use [the decision template](assets/decision.md): context, options with their trade-offs, the decision, consequences.
- A new decision starts as `proposed`. It becomes `accepted` when the owner, or the `decider` named in `~/.pdz/settings.json`, agrees. pdz-architecture, when installed, drafts records; accepting them stays here.
- Never rewrite an accepted decision. Write a new one, and set the old one to `replaced by NNNN`.

### 4. Tasks

- Split the work into **vertical slices**: each task gives something that works end to end and can be tested on its own.
- Shared contracts (types, schemas, API shapes, migrations) come first, as their own task.
- Each task row: what, the files it changes, what it depends on, its tests, and "done when".
- Two tasks that change the same file cannot run at the same time; mark them as one after the other.
- A task that cannot be finished in about a day is two tasks.

### 5. Risks and undo

List what could go wrong, how you would notice, and how to undo it: a rollback, a feature switch, a migration back.

### 6. Check the whole plan

Check all of it at once, not file by file:
- every spec story is covered by a task;
- every task has a test;
- no file is in two tasks that run at the same time;
- every decision the plan relies on exists;
- the numbers, names and versions agree in every file.

For a large plan, ask a fresh agent, or the `decider` when one is set, to look for gaps. Apply what it finds or write down why not.

### 7. Keep it true

When work moves, update the task rows **and** the plan's `status` and `updated`, in every file of the plan, not only the current one.

| Status | Means |
|---|---|
| draft | being written |
| ready | checked |
| in-progress | work has started |
| done | released and checked |
| dropped | will not be built; say why |

## Issues

In `github` mode, hand the ready plan to pdz-ticketing. It creates the milestone and the issues and writes their numbers into the last column, which is then headed `Issue`. From then on the status lives on GitHub: do not add a status column back. Copy each `Decision:` comment from the issues into `docs/decisions/log.md` in the plan update, and always before the release.

In `files` mode the last column is `Status`, holding `todo` or `done`. An optional `Note` column, placed before Status, says why a task is blocked or needs detail; it is text, not a state.

## Plan update

Only this skill writes marks in the plan; a task's pull request never does. In `files` mode the lead asks for one plan-update pull request after each wave:
1. `git switch -c plan/<version>` from the fresh default branch. Do not use `pdz worktree create`: worktree names cannot carry dots, and this branch is not a task.
2. `pdz track check --release vX.Y.Z` lists each merged task whose mark is missing. Give `--release` always: without it the command works only while exactly one plan is in progress. Without `gh` it says "cannot verify": stop and report.
3. `pdz track move <id> done --release vX.Y.Z` for each of them (the task id, such as `T2`; it refuses a task that did not derive as done). Add Notes, and update `status` and `updated` as in stage 7.
4. Open the pull request with no closing line. In `github` mode the plan sync pull request is the same kind and carries `no-issue`.

## Reading page

1. Build the page: `pdz page build plans/vX.Y.Z/plan.md`.
2. Check it: `pdz page check <page>`, then look at the screenshots.
3. Where you can publish a page (an Artifact in Claude), publish it and give the link. Republish the same page when the plan changes.
4. Elsewhere, give the path of the HTML file.

Never write a link to a private page into the repo.

## Report

The release, the number of tasks and which can run at the same time, the decisions written, the top three risks, and the page link.
