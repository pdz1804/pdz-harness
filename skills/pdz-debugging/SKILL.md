---
name: pdz-debugging
description: Use when something fails and nobody knows why yet - a crash, a wrong result, a red CI job, a flaky or slow run, a bug that came back. Gives the proven root cause and a test that fails because of it. Not for shipping the fix (pdz-cooking), designing a test suite (pdz-testing) or judging a change (pdz-reviewing).
license: MIT
metadata:
  version: 0.1.0
---

# pdz-debugging

Proves **why** something fails. A cause is proven, not guessed: removing it removes the failure, and putting it back brings the failure back.

This skill creates no worktree, commit or push. It hands the cause and a failing test to pdz-cooking, which ships the fix.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A failure: an error message, a failed job, a wrong result, a report from a user.
- The repo: `AGENTS.md`, the test map (`docs/architecture/tests.md`), the code and its history.

## Output

- The **cause**: what is wrong, where, and why it produces this symptom.
- A **failing test** that fails because of that cause, left uncommitted in the working tree. pdz-cooking makes it the first commit.
- The **evidence**: reproduction steps, commands, results, and the hypotheses that were disproven.

## Rules that do not bend

- No retry until it passes. A run that passes once proves nothing about a failure that comes and goes.
- No skipped, deleted or weakened test, and no longer timeout that only hides the symptom.
- No experiment on production data or a live system. Reading logs and metrics is fine. To change anything, use a local or test copy. When only production shows the failure, stop and ask the owner.
- No secrets or personal data copied into notes, tests or test data.
- Never discard or stash work that is not yours.
- No fix yet. A change made while proving the cause is an experiment and is undone afterwards.

## Stages

Do the stages in order. Do not move to the next stage while its "Done when" is false.

### 1. Reproduce

- Write the exact steps: commit, commands, input, settings, versions, operating system.
- Write what you expected and what happened.
- For a failure that comes and goes, run the same steps many times and write the rate, such as 3 of 20.
- If it does not happen on your computer, find the difference from where it does: versions, settings, data, time, load, order of tests.

Done when the written steps produce the failure, or you have the rate at which they do. If you cannot get there, stop and report what you tried and what information is missing.

### 2. Read everything

- Read the whole error, the whole stack and the logs from before the first sign, not only the last line.
- Find the **first** thing that went wrong. Later errors are often its results.
- For a CI failure, read the full log of every failed job.

Done when you can quote the first unexpected line and say where it comes from.

### 3. Narrow down

- Ask what changed since it last worked: code, dependencies, settings, data, environment.
- When a good and a bad commit are known, use `git bisect` with a command that tells them apart. It needs a clean tree. If the tree holds other work, ask pdz-cooking for a worktree.
- Cut the case down: the smallest input and the fewest parts that still fail.
- Check values at the borders between parts, to find where right turns into wrong.

Done when you can name the smallest case and the part where it goes wrong.

### 4. Write hypotheses

Before changing anything, write each idea in this table:

| Hypothesis | If true, we will see | Disproven if | Test | Result |
|---|---|---|---|---|

An idea with nothing that could disprove it is not ready. Test first the one that is cheapest to rule out.

Done when every hypothesis in the table has a "Disproven if" and a test that could show it.

### 5. Test one thing at a time

- Change one thing, run the smallest case, write the result, then undo the change.
- Prefer looking over changing: a log line, a debugger, an assertion.
- Mark every temporary probe with one word you can search for later.

**Stop rule.** After three disproven hypotheses, stop guessing. Go back to stage 1 and check the facts you assumed. After three more, stop and report: what is known, what is ruled out, what to look at next. The design may be wrong; say so.

Done when one hypothesis survives a test that could have disproven it.

### 6. Prove the cause

- Turn the suspected cause **off**: the failure goes away.
- Turn it **on** again: the failure comes back.
- Explain every symptom you recorded. One that the cause does not explain means there is a second cause, or this is not the cause.
- For a failure that comes and goes, force the condition (order, delay, seed, load) until it fails every time. If you cannot, run both states many times, enough that the difference is not luck, and write the counts.

Done when off and on both behaved as predicted.

### 7. Write the failing test

- Use the repo's test tool and patterns. Test the behaviour, not the way the code is written.
- It must fail with the cause on, for the reason you found. Read the failure message to confirm.
- It must pass with the cause off. Then put the code back.
- When no automated test can show it, write the exact repeatable check instead and say why.

Done when the test fails for the right reason on the unchanged code.

### 8. Clean up

- Search for your probe word and remove every probe.
- Undo experiment changes, end a bisect with `git bisect reset`, stop processes you started.
- Read `git status` and `git diff`: only the failing test is yours to leave behind.

Done when the diff holds the test and nothing else from this work.

## Report

- **Cause:** one or two sentences, with file and line.
- **Proof:** what happened with the cause off and on, with commands and counts.
- **Test:** its path, how to run it, and the failure message.
- **Ruled out:** each disproven hypothesis and what disproved it.
- **Next:** hand the test and the cause to pdz-cooking. Name other places with the same mistake, and anything still unexplained.

When the cause is not proven, say "not proven" first. Do not present the best guess as the cause.
