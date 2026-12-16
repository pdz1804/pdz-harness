---
name: pdz-architecture
description: Use when software needs its architecture worked out - parts and boundaries, where data lives, how it survives failure, which trade-off to take, which design pattern fits a need - or when an existing repo's structure needs a health check, or moving to a new shape in safe slices. Writes docs/architecture/ pages, drafts decisions as proposed and ranks risks. Not for one pull request or diff (pdz-reviewing) or ordering the build into tasks (pdz-planning).
license: MIT
metadata:
  version: 0.1.0
---

# pdz-architecture

Works out how a system should be put together, or how well an existing one is. Every choice traces back to a need that has a number, and every statement about existing code points to the place that shows it.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

One of:
- **Design:** goals, a spec or a request for something not built yet, or a large new part of an existing system.
- **Judge:** a repo, with the question that prompted it when there is one ("will this hold ten times the load?").
- **Refactor:** a repo whose structure must change without a rewrite, with the need that is not met today.

Also read: `AGENTS.md`, `docs/specs/`, `docs/architecture/` and `docs/decisions/`, where they exist. An accepted decision is a given; reopen it only with a new fact, by drafting a record that would replace it.

## Output

- Pages in `docs/architecture/`. The first is `overview.md`. Only a new one starts from [the overview template](assets/overview.md); in an existing one, keep what is there and add or update sections. Add a page only when a subject no longer fits there. A repo that already has pages keeps their names.
- `docs/decisions/NNNN-title.md` for each hard-to-undo choice, **drafted with `status: proposed`**, in the shape of the repo's records or of pdz-planning's decision template: context, options with trade-offs, decision, consequences.
- Ranked risks, in the Risks section of the overview. In a public repo, an unfixed security hole that someone could exploit is left out (see the rules below).

What it leaves to others:
- Accepting a decision, and the decision log: pdz-planning.
- `docs/architecture/tests.md`: pdz-testing. Name what must be tested and hand over.
- Correcting text that has merely gone stale: pdz-docs. This skill changes the structure described.
- `AGENTS.md` and code: not touched.

## Stages

Stage 7 is for judging only, and stage 9 for Refactor only. All modes use stages 1 to 5 as their questions. **Design** answers them with choices. **Judge** answers them from the code as it is, then tests the answers in stage 7. **Refactor** runs stages 1 to 5, 7, 6 and 9, then 8 and 10: judge the code as it is, choose a target, plan the move, then rank risks and hand over.

### 1. What forces the design

- List the quality needs that would change the shape if they changed: load, data size and growth, response time, allowed downtime, data loss allowed, security and privacy duties, cost ceiling, who runs it and with what skill.
- Give each a number and a unit, and say where it came from: the owner, a spec, a measurement. A guess is written as "assumed".
- List the fixed constraints: existing systems, deadline, platform, team.

Done when at least the top three needs have numbers. "Fast" or "scalable" is not a need yet.

### 2. Parts and boundaries

- Name each part, its one job, what it owns and what it may depend on.
- A part that has code names its folder in backticks with a closing slash, like `src/api/`. Write only folders that exist in that form: `pdz repo-check` refuses a page that names a missing one.
- Mark every boundary crossed at run time: process, network, trust, third party. Say what crosses it and in which format.
- Start with the fewest parts that meet stage 1. Each extra one names the need that pays for it.

Done when every job has exactly one part, and the dependencies contain no cycle or the cycle is explained.

### 3. Main flow

Follow the most important request or job from start to finish: each step, the part that does it, whether the caller waits, and where the time goes against the response-time need.

### 4. Data

For each kind of data: who writes it, who reads it, where it lives, how long it is kept, how it is backed up and restored, how its shape changes without downtime, and what in it is sensitive.

Done when no data has two writers, or the way they agree is written down.

### 5. Failure modes

For each part and each boundary, ask what happens when it is slow, down, wrong or called twice, and when input is hostile. Write what the user sees, what is lost, how it recovers, and what signal tells someone.

### 6. Options and trade-offs

- Where a choice is real, compare at least two options against the needs of stage 1, including the simplest one that could work.
- Say what each gives up. An option with no cost has not been looked at closely enough.
- A fact that decides between them (a limit, a price, a behaviour) is checked in current docs or a small experiment. A question needing several sources goes to pdz-researching; while that skill is not installed, research it here.
- Run the fit check ([steps](references/fit-check.md)): start from a need of stage 1, list at most 5 candidates from [the pattern index](references/pattern-index.md) with "no pattern" always among them and the simplest first, and flag each as overkill or anti-pattern where the numbers say so.
- Draft a decision record for each choice that is hard to undo.

### 7. Judge: claims with evidence

- Every claim about the existing system cites `path:line`, a command with its output, or a measurement. A claim without one is written as a question.
- Read the code, not only the existing pages. Where they disagree, the code is what happens; note the difference.
- Check each need of stage 1: met, not met, or not proven, with the evidence, as an extra column of the needs table.
- Say what you did not read.

### 8. Ranked risks

Rank by how likely it is and how much it hurts, worst first. Each risk has:
- the situation that triggers it;
- the evidence or the assumption behind it;
- how it would be noticed: an alert, a metric and its threshold, a failing check;
- the smallest thing that would reduce it.

A risk nobody would notice ranks higher, and its first action is to make it visible.

### 9. Migration (Refactor only)

Details in [refactor and migration](references/refactor-migration.md).

- Pick the route: strangler fig, branch by abstraction, or small steps inside one module.
- Pin today's behaviour with characterization tests first. Hand the list to pdz-testing; no slice starts until they pass on the untouched code.
- Cut the move into slices that each ship and undo alone. Name the smallest first slice and the exact step that undoes it.

Done when the first slice has a guard, a switch and an undo, and nothing here needs a rewrite in one go.

### 10. Check and hand over

- Walk each need of stage 1 through the parts, the flow and the failure modes. A need with no answer is a gap: say so.
- Names and numbers agree across every page and record.
- For a design that is costly to get wrong, ask a fresh agent to attack it, then fix the gaps or write down why not.
- Hand over: proposed decisions, the build and in Refactor mode the ordered slices to pdz-planning; the behaviours to pin to pdz-testing.

## Diagrams

Draw a diagram only when it shows what a table cannot. In these pages, draw it as a short fenced `text` block: it shows on GitHub and on the reading page. An SVG file shows on GitHub, but the reading page cannot embed it (`![...]` comes out as a stray `!` and a link), so only link to it there, without the `!`. Render a diagram in light and in dark and look at both: no text outside the canvas, overlapping or crossed by a line. The words around it must still make sense without it.

## Reading page

For a long overview or judgement, build a page with `pdz page build docs/architecture/overview.md`, check it with `pdz page check <page>`, look at the screenshots, then publish it where you can, or give the file's path. Never write a link to a private page into the repo.

## Rules that do not bend

- A decision drafted here stays `proposed`.
- No number without its source, and no claim about code without its place.
- Never copy secrets or personal data into a page. Name the file and line instead, unless the next rule applies.
- In a public repo, never write an unfixed security risk that someone could exploit into a page or a record, not even as a file and line. Tell the owner in the report and follow the repo's `SECURITY.md`. Treat a repo as public until you know it is not.
- One pull request or diff is pdz-reviewing's job.

## Report

The mode (Design, Judge or Refactor), the pages written, the needs with their numbers, the decisions proposed, the top three risks with how each would be noticed, and what was not checked.
