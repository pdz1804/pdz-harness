---
id: 0001
title: One harness of coding skills for any repo
status: proposed
version: 1.6
created: 2026-12-12
updated: 2026-12-17
target_release: v0.1.0, v0.2.0, v0.3.0 and v0.4.0
---

# One harness of coding skills for any repo

## Problem

Coding agents follow written rules only when they remember them. Work gets merged with an unread review comment, plans and code drift apart, and two skills give different orders for the same step.

## Who it is for

One developer, or a small team, who works with Claude Code and Codex in many repos.

## User stories

| # | As the owner I want to | Done when |
|---|---|---|
| 1 | bring any repo, new or old, up to one standard | one command lists what is missing, and the skill adds it without breaking what works |
| 2 | start every feature from a written spec and a release plan | code work refuses to start without a plan file |
| 3 | hand over one task, or several at once | each task runs in its own worktree and ends as its own pull request; worktrees are removed after the merge |
| 4 | trust that a merge is safe | a script refuses to merge while a job is unfinished, a log has an unexplained error, or a review comment is open |
| 5 | read a review quickly | a summary first, then comments on the exact lines with problem, cause and fix |
| 6 | read plans, research and guides comfortably | each one is published as a formatted page, made from a Markdown source file, kept in the repo when the subject belongs to it |
| 7 | use the same skills in Claude Code and Codex | both tools list them and follow them from one source folder |
| 8 | never wonder which skill to use | each risky action has exactly one owner, and a test finds skills that overlap |
| 9 | pick a design pattern, or refactor, from a need and not from fashion | `pdz-architecture` offers a fit check and a Refactor mode (spec 0004, stories 1 to 6) |
| 10 | turn my repeated flows into reviewed skills | `pdz-improving` mines my own history and installs only what I approved (spec 0004, stories 7 to 14) |
| 11 | have a release show itself on GitHub | at release, `pdz-shipping` updates the repository description and topics from the release notes with `gh repo edit` |
| 12 | get a short status while agents or CI run, without asking | from the first hand-out until the work ends or stops on a blocker, a status arrives every 2 to 5 minutes (default 5; I may set a value in that range). The session I read reports it, using a timer the host offers (loop or cron); with no timer it says so once, then reports at every step it regains control. A change gives one small table (merged, in review, not started, release, blockers or red CI), no change gives one line. It is read from live state (git, pull requests, issues, CI), never from a worker's claim. A status check edits, merges and messages nothing. The timer is removed with the final report |

## Not in scope

- A hosted service or a user interface.
- Language-specific coding rules. The standard says what must exist, and the repo picks the tool.
- Replacing the review of a person where a team requires one.

## Skills

| Skill | One job | Input | Output | Not for |
|---|---|---|---|---|
| `pdz-setup` | Bring a repo up to the standard | a folder, empty or not | a pass/fail list, then the missing files, hooks, CI and branch rules | designing the system (`pdz-architecture`) |
| `pdz-spec` | Say what to build and for whom | an idea or a request | `docs/specs/NNNN-name.md` | how to build it (`pdz-planning`) |
| `pdz-planning` | Say how to build it, and in which release | a spec | `plans/vX.Y.Z/` | writing code (`pdz-cooking`) |
| `pdz-cooking` | Turn one or more planned tasks into pull requests | a plan, or tickets | code, tests and an open pull request per task | merging (`pdz-shipping`) |
| `pdz-reviewing` | Judge one change | a pull request, branch or local diff | a verdict, a summary and line comments | judging a whole system (`pdz-architecture`) |
| `pdz-shipping` | Merge, release, test what was released, undo it | an approved pull request | a merged change, a release, a pass/fail table | fixing what fails (`pdz-cooking`) |
| `pdz-understanding` | Explain anything to a reader | a repo, library, paper or idea | a guide whose claims point to their source | keeping repo docs current (`pdz-docs`) |
| `pdz-researching` | Answer an open question from several sources | a question | a report that marks proven and unproven | explaining one known thing (`pdz-understanding`) |
| `pdz-architecture` | Design a system, refactor an existing one in slices, or judge it; choose patterns by need | goals, or a repo | architecture pages, a pattern fit check, a migration path, decision records, ranked risks | judging one change (`pdz-reviewing`) |
| `pdz-ticketing` | Keep a plan's task state true: in the plan and git, or as issues when the tracker is `github` | a plan | milestone, issues, their state, an optional board | doing the work (`pdz-cooking`) |
| `pdz-leading` | Drive a goal from request to release | a goal or a release | tasks handed out, and a status table | a single step another skill owns |
| `pdz-debugging` | Prove a cause | a failure | the cause, and a test that fails because of it | shipping the fix (`pdz-cooking`) |
| `pdz-testing` | Design the tests and keep them fast | a repo or a feature | a test map, tests, and the number of shards to use | editing CI files (`pdz-setup`) |
| `pdz-docs` | Keep repo docs true to the code | a change, or a repo | updated README, AGENTS.md and architecture pages | a guide for learning (`pdz-understanding`) |
| `pdz-improving` | Find repeated flows in the owner's own agent history and propose skills, rules or edits | Claude and Codex logs on this computer | redacted candidates, drafts with evals, and an owner-approved install into the user skills folder | researching a question (`pdz-researching`), or editing a `pdz-*` skill (a pull request) |

## Who may do what

Each action has one owner. Every other skill hands over. `skill-check` enforces the actions listed in `skills/actions.json`; the rows about single documents are kept by review.

| Action | Owner |
|---|---|
| Create or change hooks, CI files, templates and branch rules | `pdz-setup` |
| Create or change a spec | `pdz-spec` |
| Create or change a release plan, including every task's Status mark when the tracker is `files` (one plan-update pull request per wave, asked for by the lead; task pull requests never edit the plan) | `pdz-planning` |
| Accept a decision record, or add an entry to the decision log | `pdz-planning`; `pdz-architecture` only drafts `proposed` records |
| Write the test map and choose the shard count | `pdz-testing`; `pdz-setup` wires each listed command into CI |
| Change the structure described in `docs/architecture/`, including a migration path and the pattern fit check | `pdz-architecture`; characterization tests go to `pdz-testing`, which owns the test map; `pdz-docs` only corrects text that no longer matches the code; `pdz-setup` asks for the first page |
| `AGENTS.md` | `pdz-setup` creates it, `pdz-docs` keeps it up to date; `pdz-improving` never writes it or any repo file, it hands rule proposals to `pdz-setup` or `pdz-docs` |
| Research that needs several sources | `pdz-researching`; its report becomes the plan's `research.md` |
| Create or change issues, labels, milestones and project boards | `pdz-ticketing` |
| Mine agent history and install a learned skill into the user skills folder (`improve`) | `pdz-improving`; `skills/actions.json` gets the row in the pull request that adds the skill |
| Create and remove worktrees | `pdz-cooking` |
| Commit, push, open a pull request, answer review comments | `pdz-cooking` |
| Give a verdict on a change | `pdz-reviewing` |
| Merge, tag, publish a release, undo a release | `pdz-shipping` |
| Publish a page for reading | the shared publishing step, called by the skill that owns the content |

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-12 | First version |
| 1.1 | 2026-12-15 | One writer named for each document |
| 1.2 | 2026-12-15 | Story 6: a page's Markdown source is kept in the repo only when the subject belongs to it |
| 1.3 | 2026-12-15 | v0.3.0: stories 9 and 10; `pdz-architecture` gains patterns and a Refactor mode; new skill `pdz-improving` and action `improve`; `pdz-planning` alone writes plan marks; `pdz-improving` never writes repo files |
| 1.4 | 2026-12-16 | v0.3.0: story 11, `pdz-shipping` updates the repository description and topics at release |
| 1.5 | 2026-12-16 | v0.3.0: the `pdz-ticketing` row names both tracker modes |
| 1.6 | 2026-12-17 | v0.4.0: story 12, the status cadence in chat while work runs |
