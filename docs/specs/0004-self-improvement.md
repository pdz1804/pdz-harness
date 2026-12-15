---
id: 0004
title: Design patterns before a build, and skills learned from your own history
status: proposed
version: 1.0
created: 2026-12-15
updated: 2026-12-15
target_release: v0.3.0
---

# Design patterns before a build, and skills learned from your own history

Research: [plans/v0.3.0/research.md](../../plans/v0.3.0/research.md). The tracker change of the same release is in [spec 0003](0003-work-tracking.md) and [decision 0007](../decisions/0007-files-by-default-github-on-request.md).

## Problem

Two gaps. First, before a new project or a big refactor, the kit has no help choosing among known designs, and none for moving old code to a new shape without a rewrite. Agents then reach for a fashionable pattern, or rewrite in one go. Second, the owner repeats the same flows with coding agents session after session, and nothing turns that repetition into a skill, a rule or an edit to an existing skill.

## Who it is for

| Who | What they need |
|---|---|
| The repo owner | a design chosen from a need, with "no pattern" always on the table, and a refactor that can be undone slice by slice |
| The same owner, over months | a short list of repeated habits worth writing down, each reviewed before it exists |
| An agent drafting a skill | a fixed procedure, and a script that does the counting and redaction |

## User stories

Patterns (no new skill: `pdz-architecture` gains a mode and a check).

| # | As the owner I want to | Done when |
|---|---|---|
| 1 | get a pattern shortlist for a new design | stage 6 of `pdz-architecture` starts from a need named in stage 1, lists at most 5 candidates, always includes "no pattern", and puts the simplest first |
| 2 | be told when a pattern is too much | each candidate carries a flag when it is overkill for the numbers in stage 1, or matches a known anti-pattern, and the page says why |
| 3 | find a pattern by the problem it solves | `references/pattern-index.md` is sorted by problem; each row has a name, our own one-line paraphrase and an https link; `skill-check` fails a row without a link |
| 4 | refactor existing code without a big rewrite | the Refactor mode runs stages 1 to 5 and 7 on the existing code, then a Migration stage that picks strangler fig or branch by abstraction and names the smallest reversible first slice |
| 5 | have the behaviour pinned before it moves | the Migration stage hands characterization tests to `pdz-testing`, which owns the test map, and no slice starts until they pass |
| 6 | trust the catalog is not copied | no pasted text, diagrams or code from a source; sources are the ones listed in the research, without `patterns.dev` and AWS |

Self-improvement (`pdz-improving` and `pdz mine`).

| # | As the owner I want to | Done when |
|---|---|---|
| 7 | see my repeated flows | `pdz mine mine` reads Claude and Codex logs line by line and writes `candidates.json` and `report.md` under the harness home in `improve/`, and nowhere else |
| 8 | get only patterns that are real | a candidate needs at least 3 sessions on at least 2 days; prompts under 4 words and patterns seen only in the last 24 hours do not count; a run makes at most 3 drafts |
| 9 | keep my transcripts private | digests carry hashes and at most 3 redacted exemplars of 200 characters or fewer; the script refuses an output path inside any git work tree; `scanText` and the private words run over every digest and draft |
| 10 | be safe from text in my history | mined text sits in a fenced data block and is never followed as an instruction; `lint` refuses a draft that holds a URL or a shell line taken from a transcript |
| 11 | review before anything exists | a draft comes with `evals.json` (5 prompts that should trigger it, 5 that should not); I read the diff; `install <id>` installs only a draft whose hash I approved |
| 12 | keep installed skills apart from the kit | `install` writes only to my user skills folder, keeps its own ledger, never touches this repo or the installer's manifest, and refuses a `pdz-*` name or a folder that already exists |
| 13 | not freeze a wrong habit | a flow followed by a correction or a revert is dropped; a pattern last seen over 30 days ago is stale; a flow an existing skill covers becomes a proposed edit to that skill; corrections become rule proposals, not skills |
| 14 | retire what nobody uses | after 20 sessions without a trigger a learned skill is marked deprecated in the ledger and never deleted |

Intent and corrections are judged by the instructions in `pdz-improving`, by the agent that reads the report. The script counts and redacts; it holds no list of words that mean "correction".

## Not in scope

- A new skill for patterns, an `actions.json` row for it, or patterns from `patterns.dev` and AWS.
- Reading Gemini logs (a later release; the parser would need format sniffing, see the research).
- Sending any history to a service, or any model call from the script.
- Installing a learned skill without the owner's approval of its hash.
- Learning from other people's sessions.
- Changing a `pdz-*` skill automatically: a proposed edit is a pull request the owner reviews.

## Constraints

- Node built-ins only (decision 0003); logs of hundreds of megabytes are streamed, never read whole.
- Session logs hold plaintext secrets, so only redacted digests are stored.
- Logs are deleted by the agents after about 30 days; digests let a pattern span longer.
- Every script rule has a test of what it must refuse, using made-up JSONL only.
- A new description carries a "Not for" clause.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-15 | First version |
