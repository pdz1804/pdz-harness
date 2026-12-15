---
name: pdz-docs
description: Use when the README, AGENTS.md or architecture pages may no longer match the code - after a rename, a new command or flag, a removed feature or a version bump - or when someone asks whether a repo's documentation is still true. Not for explaining something to a reader (pdz-understanding) or researching an open question (pdz-researching).
license: MIT
metadata:
  version: 0.2.0
---

# pdz-docs

Keeps repo docs true to the code. A sentence that was true last month and is false today costs more than a missing one, because people act on it.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A change (a branch, a pull request or local edits): check what that change made untrue.
- Or a repo: check every claim in the pages below.

## Output

- Updated README, `AGENTS.md` and architecture pages.
- A report of what was checked and what could not be.

## What may be edited

| Page | Here |
|---|---|
| README | correct it |
| `AGENTS.md` | keep it up to date, under 200 lines. pdz-setup creates it |
| `CLAUDE.md` | only imports `AGENTS.md`. Before reducing it to `@AGENTS.md`, move every rule it holds into `AGENTS.md`. With no `AGENTS.md`, report it to pdz-setup and change nothing |
| `docs/architecture/` | only correct text that no longer matches the code. A change of structure, or a new page, goes to pdz-architecture |
| `docs/architecture/tests.md`, or the file named by `testMap` in `.pdz/config.json` | never: pdz-testing |
| specs, plans, decisions and the decision log | never: pdz-spec and pdz-planning |
| release notes and `CHANGELOG.md` | never: pdz-shipping |

A page you may not edit can still be wrong. Put it in the report and name its owner.

For a change (a branch, a pull request or local edits), edit the checkout or worktree that holds it. If no checkout holds the change, edit nothing and report the doc fixes to the branch's owner and go straight to the report. For a whole-repo check, have pdz-cooking make a new worktree from the main branch first.

## Stages

Do the stages in order. Do not move to the next stage while its "Done when" is false.

### 1. Find what may be untrue

For a change:

1. Read the whole diff against its base, and any uncommitted edits.
2. List every name it renamed, removed, added or gave a new default: commands, paths, file and folder names, settings, flags, environment variables, ports, versions.
3. Search every tracked page for each old name, for example `git grep -n -F -e "<old name>" -- "*.md"`. Search for short forms too.
4. Look for what is now incomplete: a list or table of commands, parts or settings that lacks the new one.

For a repo, list each claim in each page that could be checked: commands, paths, names, flags, versions, limits, "X does Y".

Done when you have a list: page, line, claim.

### 2. Verify each claim

The page is not evidence. Neither is another page or your memory.

- **A command:** run it and read the output. When it would deploy, publish, delete, send, spend money or change something outside this checkout, do not run it: read the script it calls instead.
- **A path or file name:** check that it exists.
- **A flag, setting or default:** find where the code reads it.
- **A version or limit:** read the manifest, the lock file or the constant.
- **A behaviour:** read the source, or the test that proves it.

Mark each claim `true`, `false`, `possible bug` or `not verified`. For `not verified`, give the reason: no access, another operating system, needs a paid service.

When the page states what the code should do and the code does otherwise, the code may be the bug. Mark the claim `possible bug`, not `false`. Do not rewrite the page to bless it: report both sides and hand the failure to pdz-cooking. A reported `possible bug` counts as resolved here.

Done when every claim on the list has a mark and its evidence.

### 3. Fix in place

- Change the false sentence where it stands. Keep the page's words, order and style; do not rewrite what is still true.
- Each fact is written in one place and linked from the others. When two pages state it, keep the one that owns it and link to it from the other.
- Add only what the change made necessary inside a page that exists: a row, a line, a step.
- Never add a doc nobody asked for. A gap that needs a new page goes in the report.

Done when no claim is marked `false`, apart from those on pages you may not edit.

### 4. Delete what is dead

- Remove instructions for commands, flags, files and features that no longer exist. Do not leave "removed" or "old" notes: git keeps the history.
- Fix or remove links that lead nowhere, including links into text you just removed.
- When unsure whether something is dead, search the code and its callers. Still unsure: keep it and report it.

Done when you have read every remaining hit for each removed name, and each is still true, deliberate history, or on a page you may not edit.

### 5. Check the pages

1. Run `pdz repo-check --json`. Fix failures in the README, `AGENTS.md`, `CLAUDE.md` and architecture items; the other items belong to pdz-setup.
2. Run `pdz private-check --all`.
3. Read your own diff. Every new command, path and name in it was verified in stage 2.

Done when both commands have run and every new sentence is backed by evidence.

### 6. Hand over

Do not commit here. Give the edited files and the report to pdz-cooking, which commits them and opens or updates the pull request.

## Report

| Page | Claim | Verdict | Evidence | Done |
|---|---|---|---|---|

Then, in short lines:

- **Not verified:** each claim and why. "Not checked" is a fine answer; a guess is not.
- **For another owner:** wrong or missing text on pages that may not be edited here.
- **Possible bugs:** where the code, not the page, looks wrong.

When nothing was untrue, say so, list what was checked and change nothing.
