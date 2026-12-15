---
id: 0001
title: One harness of coding skills for any repo
status: proposed
version: 1.2
created: 2026-12-12
updated: 2026-12-15
target_release: v0.1.0 and v0.2.0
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
| `pdz-architecture` | Design a system, or judge an existing one | goals, or a repo | architecture pages, decision records, ranked risks | judging one change (`pdz-reviewing`) |
| `pdz-ticketing` | Track a plan as issues and keep the record true | a plan | milestone, issues, their state, an optional board | doing the work (`pdz-cooking`) |
| `pdz-leading` | Drive a goal from request to release | a goal or a release | tasks handed out, and a status table | a single step another skill owns |
| `pdz-debugging` | Prove a cause | a failure | the cause, and a test that fails because of it | shipping the fix (`pdz-cooking`) |
| `pdz-testing` | Design the tests and keep them fast | a repo or a feature | a test map, tests, and the number of shards to use | editing CI files (`pdz-setup`) |
| `pdz-docs` | Keep repo docs true to the code | a change, or a repo | updated README, AGENTS.md and architecture pages | a guide for learning (`pdz-understanding`) |

## Who may do what

Each action has one owner. Every other skill hands over. `skill-check` enforces the actions listed in `skills/actions.json`; the rows about single documents are kept by review.

| Action | Owner |
|---|---|
| Create or change hooks, CI files, templates and branch rules | `pdz-setup` |
| Create or change a spec | `pdz-spec` |
| Create or change a release plan | `pdz-planning` |
| Accept a decision record, or add an entry to the decision log | `pdz-planning`; `pdz-architecture` only drafts `proposed` records |
| Write the test map and choose the shard count | `pdz-testing`; `pdz-setup` wires each listed command into CI |
| Change the structure described in `docs/architecture/` | `pdz-architecture`; `pdz-docs` only corrects text that no longer matches the code; `pdz-setup` asks for the first page |
| `AGENTS.md` | `pdz-setup` creates it, `pdz-docs` keeps it up to date |
| Research that needs several sources | `pdz-researching`; its report becomes the plan's `research.md` |
| Create or change issues, labels, milestones and project boards | `pdz-ticketing` |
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
