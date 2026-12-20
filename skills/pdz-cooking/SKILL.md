---
name: pdz-cooking
description: Use when planned work should become code - one task or several at once - ending in an open pull request that passes every check and review. Also use to answer review comments on your own pull request, and to remove a task's worktree after its merge was tested. Not for writing the spec or plan (pdz-spec, pdz-planning), judging a change (pdz-reviewing) or merging and releasing (pdz-shipping).
license: MIT
metadata:
  owns: worktree commit
  version: 0.1.0
---

# pdz-cooking

Turns planned tasks into pull requests that are ready to merge. Each task gets its own worktree, its own tests and its own pull request. Nothing goes to the main branch directly.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A plan in `plans/vX.Y.Z/plan.md` with tasks, or one task the user describes.
- The repo's `.pdz/config.json`. If it is missing:
  - a new repo, or one without CI: run pdz-setup first;
  - an existing repo whose CI and branch rules already work: add a minimal config in the first task's pull request. Take `requiredChecks` and `gateJob` from the check names the last merged pull request shows, then run `pdz merge-gate --pr <that number>`. On a merged pull request it always reports that the pull request is not open; that reason is expected. Every other reason must be true of that pull request: a check it calls missing or failed must really be missing or failed there. If it is not, the config is wrong. The full standard pass stays a separate pdz-setup task.

## Output

- One open pull request per task, made from the repo's template, which `pdz merge-gate` calls ready.
- No edit to the plan: in `files` mode `pdz-planning` writes the marks in one plan-update pull request, in `github` mode the issue holds the status.
- After pdz-shipping hands back a passing table: the worktree and branch removed.

## Stages

Do the stages in order. Do not move to the next stage while its "Done when" is false.

### 1. Context

- Read the repo's `AGENTS.md`, the plan, the specs and decisions it links to, and the code the task touches.
- If a fact is open, such as how a library behaves or what an API returns, find out: read the docs or the source, or run a small experiment. Write down what you relied on, with its source.

Done when you can name the files to change, the tests to add, and how you will know it works.

### 2. Plan

- Use the plan's task if it exists.
- Run `pdz track status --release vX.Y.Z` (needed unless exactly one plan is in progress) to see where the task stands. In `github` mode (`tracker` in `.pdz/config.json`; `files` is the default) mark its issue before you start: `pdz track move <n> in-progress`. When it refuses, somebody else has the task: stop. In `files` mode there is nothing to mark: your branch and worktree show it as in progress. Skip both when your brief says the lead already took it.
- Without a plan, a change that touches behaviour, a dependency, CI, settings or stored data goes through pdz-spec and pdz-planning first.
- A **small change** (typo, wording, a doc fix, nothing that runs) needs no plan file: the pull request text is the plan.

Done when every task has: the files it changes, what it depends on, its tests, and "done when".

### 3. Split

- List the tasks. Tasks that change the same file, or where one needs another's output, run one after the other. All others may run at the same time, at most three at once.
- Shared contracts (types, schemas, API shapes) come first, in their own task.

**One task split into stacked pull requests.** If one task needs more than one pull request, stack them: earlier pull requests say `Refs #<n>` or `Part of #<n>` in the body, and only the pull request that finishes the task says `Closes #<n>`. Merge them in order, earlier first; after each merge update the next pull request's branch from its base, because every base update makes its previous review verdict stale. With `carryVerdictOverBaseMerge` in `.pdz/config.json`, a ready verdict on an unchanged diff carries over a clean base merge; otherwise ask for a new review.

Done when you have a short table: task, files, depends on, runs with.

### 4. Build

For each task:

1. `pdz worktree create <task> --base <main branch>` makes a fresh worktree from the fetched base; it needs a reachable `origin` remote, or `--no-fetch` to branch from the local base (which may be stale). Work only inside it.
2. When the task brief or a report hands over a patch (from pdz-debugging), apply it first: run `git apply <patch>` in the worktree, confirm with `git status` that it applied, and say so in your report. If it does not apply, stop and report why.
3. Write the test first when the behaviour can be tested. For a bug, the first commit is a test that fails because of the bug; prove the cause before you change the code.
4. Make the change in small steps. Follow the repo's patterns; add no abstraction that does not remove real complexity.
5. Commit in small, working steps. Each message follows Conventional Commits and ends with the trailer from `~/.pdz/settings.json` (`coAuthor`). Do not add tool or AI attribution. Do not put plan, phase or finding numbers in messages, code, test names or migrations: say what changed.
6. Never use `--no-verify`. If a hook fails, fix the cause.

**Parallel tasks.** Give each task to its own fresh subagent: a Task agent in Claude Code, a subagent in Codex. Copy [the task brief](assets/task-brief.md) and fill it in. Each subagent works only in its worktree and only on its files. It ends with `Status: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT`. Treat BLOCKED and NEEDS_CONTEXT by changing the brief, never by sending the same brief again.

**Small-context workers.** A worker with a small context window or few tool calls, such as a free-tier model run headless:
- greps for the lines it needs (`rg -n <pattern> <path>`, or `Select-String`) and reads only the matching range, not whole files;
- never reads `.venv`, `node_modules` or another dependency or build folder;
- writes code within the first few tool calls, after the brief and the files it names;
- gets a task that spans a migration, backend and frontend split into slices before dispatch, one brief per slice.

Start it detached with its own log file and check it by the process command line: see [the headless runner recipe](references/headless-workers.md).

Done when the task's tests pass in its worktree.

### 5. Prove

- Run every command on the repo's test map (`docs/architecture/tests.md`) on this computer, not only the fast ones.
- Use the change the way a user would:
  - start the real app (backend and frontend together when both exist) and click through the feature in a browser;
  - or run the command line tool with real input.
- Read the app's logs while you do it. An error you did not expect is a failure, even when the screen looks right.

Done when the test map passes and the live run worked. Keep the evidence: commands, results, screenshots.

### 6. Review

- Ask pdz-reviewing to judge the branch against its base. The reviewer must be a fresh agent that did not write the code.
- Fix every "must fix". Answer every other finding: fix it, or say why not.

Done when the verdict is `ready` for the current commit.

### 7. Pull request

1. Hand the ready branch to the lead's push queue: pushes are serialized, one push queue per machine. Wait for the lead to run the push; do not start a push while another pre-push run is active, and never retry a push on your own: report the failure and its log to the lead. Push detached with the output in a log file and poll that log until the process exits: a slow pre-push hook must not block a worker in the foreground. See [the detached push recipe](references/headless-workers.md#detached-push). Where the repo installed pdz-setup's fast pre-push tier, the hook runs only the tests of changed files; CI runs the full suite.
2. Open the pull request with the repo's template (`.github/pull_request_template.md`), or with [the default body](assets/pr-body.md) when the repo has none.
3. Fill every section with facts from stages 5 and 6. In `github` mode the body links the issue: `Closes #<n>` on the pull request that finishes the task, or `Refs #<n>` / `Part of #<n>` on an earlier pull request of a stack (see Split); the merge gate refuses without a link. In `files` mode it has no closing line, and the pull request never edits `plans/<release>/plan.md`.
4. Then post the review from stage 6 on the pull request (pdz-reviewing does this with `pdz post-review`), so the verdict is attached to the commit.

Done when the pull request exists and carries a verdict for its head commit.

### 8. Checks and reviewers

- While waiting for CI or a review, follow pdz-leading's status cadence in the owner's session.
- Wait with `pdz merge-gate --pr <n> --wait 30`. It reads every job, every log, every thread and every review. Read its reasons; do not judge from a green tick.
- If the repo's config has `reviewBot: true`, comment the trigger from `~/.pdz/settings.json` (`reviewBot.trigger`) on the pull request.
- Ask once for each new head commit, and push nothing while the bot works: a new request or a new commit in the middle of its run can make it stop without answering.
- While its comment says it is working, wait. Ask again for the same commit only when it has not started within 15 minutes, or when it says it stopped or failed.
- After 30 minutes with no answer, report "no answer from the bot" to the owner and keep the pull request open. Silence is never approval.
- An empty list of bot comments means "not answered yet", never "done".

### 9. Fix loop

For every reason the gate gives, and every comment:

- **A failed job:** read its log and fix the cause. Never retry until it passes, and never mark a test as skipped to get green.
- **A review comment:** fix it, or reply with the reason you will not. Then resolve the thread. One reply per comment.
- After any code change, go back to stage 5. A new commit needs new checks, a new verdict and, when the repo names one, a new bot review.

Stop and report to the owner when:
- the same finding survives three fixes. The design may be wrong: say so.
- a fix would change the spec, unless `~/.pdz/settings.json` names a `decider` to settle that (see pdz-leading).
- a check cannot be read (permissions, a fork waiting for approval). Name the step a person must take.

### 10. Hand over

When `pdz merge-gate --pr <n>` exits 0, hand the pull request to pdz-shipping. Give it the pull request number and the head commit.

### 11. Clean up

After pdz-shipping returns a passing table:

1. Run `pdz worktree remove <task>`.
2. If it refuses, read why. It never deletes unmerged or uncommitted work. Fix the cause or report it; never force. If an earlier run died halfway, run it again: it finishes the folder git forgot, once the pull request is merged.
3. In `github` mode the merge closed the issue; check that it did. In `files` mode do not mark the plan: report the merge to the lead, who asks pdz-planning for one plan-update pull request after the wave.

## Rules that do not bend

- No commit to the main branch, except the first commit of a new repo, when pdz-setup asks for it.
- No `--no-verify`, no force push to a shared branch, no skipped or deleted test to get green.
- Pushes are serialized by the lead's push queue, one per machine; no worker pushes out of turn or retries a push on its own.
- No secrets, home folders or private names in any file or message. `pdz private-check` runs in the hooks.
- Write any text that goes to GitHub or git into a file with a literal (single-quoted) here-string or a file tool, and pass it with `--body-file`, `-F body=@file` or `git commit -F`. Never inline Markdown with backticks in a double-quoted string; post comments with `pdz post-comment`.
- Leave the app running at the end when the user tests it by hand, and say where it runs.

## Report

End with a short table: task, pull request, checks, verdict, bot, live test, worktree. Then one line per open problem.
