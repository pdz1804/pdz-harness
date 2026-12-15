---
name: pdz-spec
description: Use when an idea, request or feature needs to be pinned down before planning - who it is for, the problem, user stories with "done when", and what is out of scope - or when an existing spec must change. Writes a dated, versioned spec file. Not for deciding how or when to build it (pdz-planning) or for writing code (pdz-cooking).
license: MIT
metadata:
  owns: spec
  version: 0.1.0
---

# pdz-spec

Writes down **what** to build and **for whom**, so that planning, building and reviewing all check against the same text. A spec says nothing about **how**, unless the "how" is a real constraint.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- The request: an idea, an issue or a conversation.
- The repo's existing `docs/specs/`, its `AGENTS.md`, and the code the idea touches.

## Output

- `docs/specs/NNNN-short-name.md`, from [the spec template](assets/spec.md):
  - `NNNN` is the next free number, four digits;
  - the file has front matter: `id`, `title`, `status`, `version`, `created`, `updated`, `target_release`.
- A reading page of it (see "Reading page" below).

## Stages

### 1. Understand

- Read the request, then the related specs and code. Find out what exists today and what is missing.
- Search for an existing spec that covers the idea. If one does, change that spec (stage 5) instead of writing a new one.

### 2. Who and why

- Name the people it is for, and the problem in their words: what goes wrong today, how often, and what it costs.
- If the request gives a solution without a problem, write the problem it solves. If you cannot find one, say so in the spec's open points.

### 3. Stories

- Write each story as **As <who> I want to <do what>**, with **Done when**: an observable result that a test or a person can check.
- Use one row per story, and make each story small enough to ship on its own.
- Cover the unhappy paths as stories too: errors, empty states, no network, no permission.
- Write **Not in scope** just as carefully: what people might expect, but will not get now.

### 4. Settle open points

- Decide open points yourself from the repo's patterns and common practice. Write each one as an **assumption** with its reason, so a reader can challenge it.
- When `~/.pdz/settings.json` names a `decider`, ask it instead of the owner, and have pdz-planning add its answer to `docs/decisions/log.md`.
- Only a choice that is truly the owner's (for a `decider`, one that cannot be undone), stays open in the spec. Name the default you will use meanwhile.

### 5. Version and status

| Status | Means |
|---|---|
| draft | being written |
| proposed | ready for planning |
| accepted | planned into a release |
| done | shipped and checked |
| replaced | a newer spec took over; link it |

- **New spec:** `version: 1.0`, both dates today.
- **Changed scope** (stories added, removed or changed): raise the minor version, update `updated`, and add a line to the change list at the bottom.
- **Wording only:** raise the patch version.

### 6. Check

Read the spec as the person who will review the finished code:
- Can every "done when" be tested?
- Does any story say how instead of what?
- Do two stories contradict each other, or the spec contradict an accepted decision?

Fix what fails before you hand it on.

## Reading page

1. Build the page: `pdz page build docs/specs/NNNN-name.md`.
2. Check it: `pdz page check <page>`, then look at the screenshots.
3. Where you can publish a page (an Artifact in Claude), publish it and give the link. On later changes, republish the same page rather than making a new one.
4. Elsewhere, give the path of the HTML file.

Never write a link to a private page into the repo.

## Report

The spec path and link, the number of stories, the assumptions made, and anything left for the owner.
