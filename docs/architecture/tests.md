---
title: Test map
updated: 2026-12-15
---

# Test map

| Kind | Command | Where it runs | Shards |
|---|---|---|---|
| Unit and integration (scripts, with real temporary git repos) | `node --test "tests/*.test.mjs"` | pre-push, CI `test` on Linux, Windows and macOS | none, under 1 minute |
| Contract (skills against their rules) | `node scripts/pdz.mjs skill-check` | pre-commit, CI `checks` | none |
| End to end (a real page built and checked in Chrome) | `node scripts/pdz.mjs page build` then `page check` | CI `pages` | none |
| Secrets and private data | `private-check`, gitleaks | pre-commit, pre-push, CI `checks` and `secrets` | none |
| Workflow safety | zizmor | CI `workflows` | none |
| Repo standard | `node scripts/pdz.mjs repo-check` | CI `checks` | none |
| Backend, frontend | not needed: the kit has no server and no screen of its own | | |
| Skill triggers and with/without-skill runs | `tests/triggers/` requests run by hand in Claude Code and Codex | before each release | needs a model, so not in CI |
