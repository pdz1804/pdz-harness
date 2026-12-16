---
id: 0004
title: Design patterns before a build, and skills learned from your own history
status: proposed
version: 1.2
created: 2026-12-15
updated: 2026-12-16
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
| 7 | see my repeated flows | `pdz mine mine` reads Claude and Codex logs line by line and writes `candidates.json` and `report.md` under the harness home in `improve/`, and nowhere else. The subcommands are `mine`, `lint`, `install` and `purge` |
| 8 | get only patterns that are real | a candidate needs at least 3 sessions on at least 2 days; prompts under 4 words and patterns seen only in the last 24 hours do not count; sessions that ran `pdz mine` are left out; the skill's instructions, not the script, limit a run to 3 drafts |
| 9 | keep my transcripts private | the ledger keeps hashes and counts, plus the readable tool names of a repeated tool sequence when each name matches a strict tool-name shape, survives redaction unchanged and passes the private-word scan on every run; the sequence is printed inside the data fence. Exemplars come only from my own prompts, are redacted, are at most 200 characters, and there are none unless I turn them on. `scanText` and the private words run over every digest and draft. The script refuses an output path inside any git work tree: it resolves real paths (symlinks and junctions), compares case-insensitively on Windows and macOS, and refuses when git cannot be run; a harness home inside a dotfiles work tree is refused too, with a message that says to move it |
| 10 | be safe from text in my history | mined text sits in a fence whose delimiter is random per run, and the marker is escaped inside digests; the drafting step runs without tools that execute; `lint` refuses every URL and shell line in a draft unless I mark it, and my reading of the diff is the real gate, not `lint`. The tests are the three refusals: a URL, a shell line, and an unmarked line copied from a transcript |
| 11 | review before anything exists | a draft comes with `evals.json` (5 prompts that should trigger it, 5 that should not); I read the diff and record approval by passing `--approve <sha256>` to `install <id>`; `install` hashes the files it copies, so nothing can change between the check and the copy; an id that breaks the skill name rule or contains `../` is refused |
| 12 | keep installed skills apart from the kit | `install` writes only to my user skills folder, keeps its own ledger, never touches this repo or the installer's manifest, and refuses a `pdz-*` name or a folder that already exists |
| 13 | not freeze a wrong habit | the script only marks a candidate "followed by a user turn" and the agent decides whether that turn was a correction or a revert; a flow so judged is dropped; a pattern last seen over 30 days ago is stale; a flow an existing skill covers becomes a proposed edit to that skill; corrections become rule proposals, not skills |
| 14 | retire what nobody uses | the script counts a trigger only where the log shows one: Claude logs a skill-use event the script can read, Codex has none the script can rely on, so for Codex the agent judges from the report. After 20 sessions without a trigger a learned skill is marked deprecated in the ledger and never deleted |

Intent and corrections are judged by the instructions in `pdz-improving`, by the agent that reads the report. The script counts and redacts; it holds no list of words that mean "correction".

## Interfaces

- Settings, in the pdz settings file: `improve.exemplars` (boolean, default `false`) and `improve.sinceDays` (number, default 90).
- Drafts live in `improve/drafts/<id>/` under the harness home, with `SKILL.md`, `evals.json` and `meta.json`.
- A candidate id is `c-` plus the first 12 hex characters of the sha256 of its sorted member session ids. `mine` writes it to `candidates.json`; it is the only id `lint` and `install` accept, and it obeys the name rule.
- The `--approve` hash is the sha256 over the draft's files sorted by relative path (written with `/`, whatever the system), each hashed as `path\0content\0` with the content bytes unchanged. `install` re-hashes the files it copies and refuses on a mismatch.

## Not in scope

- A new skill for patterns, an `actions.json` row for it, or patterns from `patterns.dev` and AWS.
- Reading Gemini logs (a later release; the parser would need format sniffing, see the research).
- Sending any history to a service, or any model call from the script.
- Installing a learned skill without the owner's approval of its hash.
- Learning from other people's sessions.
- Changing a `pdz-*` skill automatically: a proposed edit is a pull request the owner reviews.

## Constraints

- Log roots: Claude `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`), Codex `~/.codex/sessions` (or `$CODEX_HOME/sessions`), under `%USERPROFILE%` on Windows. Environment overrides come first.
- A session is one top-level log file. Subagent files and spilled tool results under the same session folder count as that session, so one session is never counted twice.
- Default `sinceDays` is 90, and a file whose modified time is older is skipped without reading. A line over 1 MB is skipped and counted in the report.
- Claude deletes logs after about 30 days; Codex documents no sweep, so its retention is whatever is on disk and is bounded in practice by our ledger, not by the agent. Digests let a pattern span longer than the 30 days.
- The install ledger sits under the harness home in `improve/`, next to the digest ledger.
- The digest ledger is merged on each run and holds at most 5000 digests, oldest dropped first. `purge` empties it.
- Node built-ins only (decision 0003); logs of hundreds of megabytes are streamed, never read whole.
- Session logs hold plaintext secrets, so only redacted digests are stored.
- Every script rule has a test of what it must refuse, using made-up JSONL only.
- A new description carries a "Not for" clause.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-15 | First version |
| 1.1 | 2026-12-15 | Ledger cap and purge, exemplars off by default, stricter path and fence rules, approval by hash, trigger detection per agent |
| 1.2 | 2026-12-16 | Story 9: the ledger also keeps validated tool names of a tool sequence, so a candidate stays readable after Claude deletes its logs |
