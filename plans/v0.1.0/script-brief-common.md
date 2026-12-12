---
title: Shared rules for writing the harness scripts
created: 2026-12-12
---

# Shared rules for writing the harness scripts

Every script in `scripts/` follows these rules.

## Code

- Node 22 or later, ES modules (`.mjs`), **built-in modules only**. No npm packages.
- Call `git` and `gh` through `scripts/lib/cli.mjs`:
  - `run` and `must` start a program;
  - `makeGh(runner)` gives `text`, `json` and `graphql`. Its runner is injectable, so tests can fake `gh`;
  - `print(result, asJson)` writes the result;
  - `EXIT`: 0 ok, 1 blocked or refused, 2 unfinished, 64 usage;
  - `runMain(import.meta.url, main)` makes the file runnable on its own.
- Personal values come from `scripts/lib/settings.mjs`:
  - `userSettings()` reads `~/.pdz/settings.json`, or `$PDZ_HOME/settings.json` when `PDZ_HOME` is set;
  - `repoConfig(root)` reads `.pdz/config.json`;
  - `repoRoot()` finds the repo.
- Copy the shape of `scripts/private-check.mjs`:
  - `export async function main(argv)` returns an exit code;
  - arguments are read with `node:util` `parseArgs`;
  - `--json` prints a machine-readable result: `{status, title, reasons|lines, ...}`;
  - the logic is in exported pure functions, so tests reach it without a network.
- The scripts run on Windows and Linux. Use `node:path`, never hand-built paths, and no shell strings: `spawnSync` with `shell: false`.
- Comments say why, never what. Short, plain names.
- Plain, short user messages that tell the reader what to do next.

## Tests

- `tests/<script>.test.mjs` with `node:test` and `node:assert/strict`.
- Each script needs tests for what it accepts **and** for what it must refuse.
- Use temporary folders from `fs.mkdtempSync(os.tmpdir())`, and real `git init` repos where git behaviour matters.
- Never touch the real home folder: set `PDZ_HOME` and the target folders to temporary paths.
- Run `node --test "tests/*.test.mjs"` until everything passes.

## Public repo

This repo is public. Never write the following in any file:

- a personal name, a real email address, a home folder path or a drive path;
- a link to a private chat;
- the name of any private project, bot or tool.

Use `example.com`, `<user>` and `owner/repo`. After every change, run `node scripts/pdz.mjs private-check --all`; it must print OK.

## Environment

- Windows 11, Git Bash and PowerShell.
- A local hook refuses any shell command that contains the word "node_modules". Do not write that word in a shell command; use the file tools for such files.
- Do not commit, push, or create any GitHub repo, pull request or comment. The controller does that.
- Only change the files your task names.

## Finish with

```
Status: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
Summary: one or two sentences
Files: list
Tests: count passed / failed
Concerns: optional
```
