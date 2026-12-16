---
title: How the harness fits together
updated: 2026-12-16
---

# How the harness fits together

```text
 Claude Code                Codex
 ~/.claude/skills/pdz-*     ~/.agents/skills/pdz-*
        \                    /
         links to one source folder
                  |
         <clone>/skills/pdz-*/SKILL.md ---- reads ----> <repo you work in>/.pdz/config.json
                  |                                     <repo>/AGENTS.md, docs/, plans/
         calls    v
 node "$HOME/.pdz/harness/scripts/pdz.mjs" <command>
                  |
        git, gh (GitHub), Chrome (page checks)
                  |
         ~/.pdz/settings.json   personal values, never in a repo
         ~/.pdz/installed.json  what the installer added
         ~/.pdz/worktrees.json  task worktrees this kit made
```

## Parts

| Part | Folder | Depends on |
|---|---|---|
| Skills | `skills/` | the scripts, through `~/.pdz/harness` |
| Command runner | `scripts/pdz.mjs` | each `scripts/<command>.mjs` |
| Commands | `scripts/*.mjs` | `scripts/lib/` only |
| Helpers | `scripts/lib/` | Node built-ins, `git`, `gh` |
| Agents | `agents/` | one skill each; installed for Claude Code and Codex |
| Page template | `scripts/page/` | Google Fonts at view time |

The kit has 15 skills. `pdz-setup` prepares a repo. The delivery flow below uses `pdz-spec`, `pdz-planning`, `pdz-cooking`, `pdz-reviewing`, `pdz-shipping`, `pdz-ticketing` and `pdz-leading`. The other seven are called when their job comes up: `pdz-architecture`, `pdz-testing`, `pdz-debugging`, `pdz-docs`, `pdz-understanding`, `pdz-researching` and `pdz-improving`.

Rules between parts:
- A skill never repeats a rule a script enforces. It names the command and says what to do with its answer.
- Scripts never import a skill file. The only exception is `skill-check`, which reads skills as data.
- Every command returns 0 (ok), 1 (refused, with reasons), 2 (unfinished) or 64 (wrong usage), and prints JSON with `--json`.

## The main flow

`pdz-leading` can drive these steps, handing work to subagents. With `tracker` set to `github`, `pdz-ticketing` turns the plan into issues after step 2, and GitHub holds each task's status from then on. With `files` (the default) the plan's Status column and git hold it.

When the `decider` setting is filled in, the lead asks that agent instead of the owner, and `pdz-planning` copies each answer into the decision log. Steps that cannot be undone still wait for the owner.

1. `pdz-spec` writes `docs/specs/NNNN-name.md`.
2. `pdz-planning` writes `plans/vX.Y.Z/plan.md` with tasks and their dependencies.
3. `pdz-cooking` creates one worktree per task (`worktree create`), builds and tests, asks `pdz-reviewing` for a verdict, and opens a pull request.
4. `pdz-reviewing` posts the summary and line comments (`post-review`). The marker in the review names the commit it judged.
5. `pdz-cooking` answers each comment until `merge-gate` says ready.
6. `pdz-shipping` merges with the tested commit pinned, tests what was merged or released, and hands back a pass/fail table.
7. `pdz-cooking` removes the worktree (`worktree remove`).

## Where state lives

| State | Place | Who writes it |
|---|---|---|
| Personal values, including `decider` | `~/.pdz/settings.json` | the owner, once |
| Choices made and who made them | `<repo>/docs/decisions/log.md` | `pdz-planning` |
| Installed files | `~/.pdz/installed.json` | `install` |
| Task status, `files` tracker | the plan's Status column, corrected from git and pull requests | `pdz-planning` writes marks; `track status` reads git |
| Task status, `github` tracker | GitHub issues and milestones | `track`, and merged pull requests |
| Mined digests, drafts and the learned-skill ledger | `~/.pdz/improve/`, outside every repo | `mine` |
| Task worktrees | `~/.pdz/worktrees.json` | `worktree` |
| A repo's rules | `<repo>/.pdz/config.json` | `pdz-setup` |
| Verdicts | hidden markers in pull request reviews | `post-review` |
