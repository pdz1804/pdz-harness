---
id: 0001
title: One owner for each risky action
status: proposed
date: 2026-12-12
---

# One owner for each risky action

## Context

Skills that overlap give an agent two orders for one step. The kits we studied had up to four skills that review a pull request, and different rules for committing.

## Decision

Each action that changes something outside the conversation has one owner skill, listed in spec 0001. Every skill description ends by naming what it is not for. A test reads the table and all skills, and fails on a second owner.

## Consequences

Adding a skill means changing the table first. A task that crosses several owners takes more hand-overs.
