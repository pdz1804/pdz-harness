---
title: Test map
updated: 2026-12-20
---

# Test map

| Kind | Command | Where it runs | Shards |
|---|---|---|---|
| Unit and integration (scripts, with real temporary git repos) | `node --test "tests/*.test.mjs"` | pre-push, `npm run check`, CI `test` on Linux, Windows and macOS | none, under 1 minute |
| Contract (skills against their rules) | `node scripts/pdz.mjs skill-check` | pre-commit, `npm run check`, CI `checks` | none |
| End to end (a real page built and checked in Chrome or Edge) | `node scripts/pdz.mjs page build` then `page check` | CI `pages` only (not `npm run check`); needs Chrome or Edge, or `PDZ_CHROME` | none |
| Secrets and private data | `private-check --all`, gitleaks | private-check: pre-commit, pre-push, `npm run check`, CI `checks`; gitleaks over the full history: CI `secrets` only (not `npm run check`) | none |
| Workflow safety | zizmor | CI `workflows` only (not `npm run check`) | none |
| Repo standard | `node scripts/pdz.mjs repo-check` | `npm run check`, CI `checks` | none |
| Scripts parse | `for f in scripts/*.mjs scripts/lib/*.mjs; do node --check "$f"; done` | CI `checks` only (not `npm run check`) | none |
| Backend, frontend | not needed: the kit has no server and no screen of its own | | |
| Skill triggers and with/without-skill runs | `tests/triggers/` requests run by hand in Claude Code and Codex | before each release | needs a model, so not in CI |
