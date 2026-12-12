---
id: 0002
title: Gates are scripts, judgement is prose
status: proposed
date: 2026-12-12
---

# Gates are scripts, judgement is prose

## Context

A merge went out while a reviewer had a blocking comment open, because "checks are green" was read as "ready". Written rules are skipped under pressure.

## Decision

Anything with a yes or no answer is a script that exits with an error. `pdz-shipping` merges only through the merge gate. The gate pins the commit, waits for every job, reads every log, and needs every comment and review resolved. When it cannot tell, it answers "unfinished", never "passed".

## Consequences

Scripts need tests and upkeep. A rule that cannot be checked is marked as a judgement in the skill.
