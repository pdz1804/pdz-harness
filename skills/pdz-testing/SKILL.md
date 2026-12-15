---
name: pdz-testing
description: Use when a repo or a feature needs its tests designed - which level proves each behaviour, which bad inputs must be refused, what the test map lists - or when a slow or flaky test suite needs measuring, a shard count or steadying. Writes docs/architecture/tests.md and tests. Not for editing CI files or hooks (pdz-setup), proving why something fails (pdz-debugging) or building a feature (pdz-cooking).
license: MIT
metadata:
  version: 0.1.0
---

# pdz-testing

Decides what gets tested and at which level, writes the tests, and keeps them fast and steady.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A repo, or one feature with its spec or task.
- The code, the tests that exist, the test map if there is one, the CI files (read only) and `.pdz/config.json`.

## Output

- The test map, `docs/architecture/tests.md` (or the `testMap` path in `.pdz/config.json`), from [the test map template](assets/test-map.md).
- The tests.
- The number of shards for each suite, with the time it was measured at. "None" is the usual answer.

Before you write a test or the map, ask pdz-cooking for the task's worktree, and write them there. When its task called you, use that one. The changes reach the repo through its pull request. New or changed commands and shard counts go to pdz-setup, which wires them into CI and hooks.

## Stages

### 1. Look

1. Read the kind of repo in `.pdz/config.json`:
   - docs: only links and spelling are checked;
   - small: what it does decides. Code that talks to a database, a service or a browser needs the integration, contract or end-to-end tests for that;
   - app: every row of the map, unless its condition is not true.
2. Run the tests that exist. Note what passes, what fails and how long each suite takes.
3. List the behaviours to prove: the spec's "done when" lines, the public interfaces, the main user journeys, past bugs.

Done when you have that list and the measured times.

### 2. Choose the level

Put each behaviour at the lowest level that can fail for the right reason. Do not prove it again higher up.

| Behaviour | Level | Row on the map |
|---|---|---|
| A rule or calculation on one side, nothing outside it | unit | Backend or Frontend |
| What a screen part shows and does for given data | component | Frontend |
| Code that works with a real database, queue, file system or git | integration | Integration |
| A shape others rely on: an API, an event, a file format, command output | contract | Contract |
| A main user journey through the running app | end to end | End to end |
| The built or deployed thing starts and answers | smoke | Smoke, when something is released |

For every behaviour that accepts input or changes something, also list what it must refuse: bad or missing input, the wrong user, a second try, a limit passed, a dependency that is down. Each gets a test that checks the refusal and that nothing was changed.

### 3. Write the tests

Work in the worktree pdz-cooking gave you for this task. No worktree yet: ask for it before the first file.

- See each new test fail once, for the reason it names. A test that cannot fail proves nothing. A bug fix starts with a test that fails because of the bug.
- Check what a user or caller can observe, not private steps.
- No sleeping to wait: wait for the condition, with a time limit, or control the clock.
- No order dependence: each test makes its own data and cleans up, so it passes alone, in any order and beside others.
- Fix what would change between runs: time, random seeds, ports, locale, the network to services you do not run.
- Use the real dependency where it is cheap to start. Fake only what you cannot run.
- When a test causes an error on purpose, have it print `expected, a test causes this on purpose` next to it. Any other error in a CI log blocks the merge.
- Never skip, delete or weaken a test to get green.

Done when the new tests pass, alone and with the whole suite.

### 4. Keep it fast and steady

The limits:

| When | What runs | Limit |
|---|---|---|
| Commit | format, lint, secret scan, tests of the changed files | 10 s |
| Push | types, all unit tests | 60 s |
| Pull request | everything on the map, build, safety checks | 5 min |
| Main | the same, then the smoke test of the build | 10 min |
| Every night | dependency scan, full browser list | none |

**Measure before you change anything.** Time each suite, and in CI separate the setup from the tests. Find the slowest tests and remove their waste, such as repeated setup. When CI is still over its limit, go in this order: cache dependencies, run independent jobs side by side, shard the slowest suite, move rare checks to the nightly run.

**Shards** only for a suite measured over 5 minutes, because each shard repeats the setup. Choose the smallest number that brings it back under the limit, say how the results are joined, and measure again.

**Flaky tests** (pass and fail on the same code) fail the run and get a ticket, through pdz-ticketing when the repo tracks work. Set the runner so that a pass on retry still fails. Fix the cause: retrying is not a fix. When the cause is not clear, pdz-debugging proves it; while that skill is not installed, prove it with a test that fails every time before you change the code.

### 5. Write the map

1. In the task's worktree from pdz-cooking, fill in [the template](assets/test-map.md). The rows for backend, frontend, integration, contract and end to end are always there.
2. A row that is "not needed" gives the reason and no command.
3. Write each command in backticks, as CI will run it, starting with the tool's name. A command that only the release step runs has no backticks.
4. Run every command on the map on this computer.
5. Run `pdz repo-check`. It checks only commands that start with `npm`, `pnpm`, `yarn`, `npx`, `node`, `python`, `python3`, `pytest`, `uv`, `go`, `cargo`, `make`, `deno`, `bun`, `dotnet`, `mvn`, `gradle`, `bash`, `sh`, `pwsh`, `playwright`, `vitest` or `jest`, and passes over every other one without a word.
6. Look for each other command, such as `./gradlew test`, in the CI `run:` lines yourself.
7. A command that no CI job runs, found either way, goes to pdz-setup, unless only the release step runs it. Do not take it off the map.

Done when every row has a command that passed here or a reason, and every command has a CI job, is run by the release step only, or is named as work for pdz-setup.

## Report

The map rows added or changed, tests added and their results, suite times before and after, the shard count, what pdz-setup must wire, and what is still not tested and why.
