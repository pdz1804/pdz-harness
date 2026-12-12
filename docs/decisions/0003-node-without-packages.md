---
id: 0003
title: Scripts use Node and no packages
status: proposed
date: 2026-12-12
---

# Scripts use Node and no packages

## Context

The scripts must run on Windows, macOS and Linux, in any repo, whatever its language.

## Decision

All scripts are `.mjs` files for Node 22 or later, use only built-in modules, and call `git` and `gh`. No shell-specific scripts.

## Consequences

Node must be installed, also in a Python or Go repo. No package means no install step and no supply-chain risk.
