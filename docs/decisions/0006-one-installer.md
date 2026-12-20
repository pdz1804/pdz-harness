---
id: 0006
title: One installer for every agent, and a plugin manifest only where it is tested
status: proposed
date: 2026-12-15
---

# One installer for every agent, and a plugin manifest only where it is tested

## Context

Each coding agent has its own plugin format. Most of them also read skills from the shared folder `~/.agents/skills`; Claude Code reads `~/.claude/skills`. The skills call scripts that a skills-only installer would not bring along.

## Options

| Option | Good | Bad |
|---|---|---|
| A manifest per agent | native in each | many files to keep in step, most untested |
| `npx skills add` only | nothing to build | brings no scripts and no agents, so the gates go missing |
| Our installer through `npx`, plus a Claude Code marketplace | one command everywhere, scripts included | needs Node 22 |

## Decision

`npx -y github:pdz1804/pdz-harness install` is the way in. It copies the files into the pdz home, because the `npx` cache does not last. Claude Code users may use the plugin marketplace instead.

## Consequences

Upgrading means running the command again. Another agent gets its own manifest only after someone has installed from it and seen the skills load. We would know the choice is wrong if an agent stops reading `~/.agents/skills`.

## Follow-up

Installs and upgrades pin the latest released tag (`npx -y github:pdz1804/pdz-harness#v0.5.0 install`); `#main` is the explicit opt-in for unreleased changes, as the decision log row of 2026-12-20 records.
