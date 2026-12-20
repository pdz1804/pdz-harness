---
name: pdz-reviewing
description: Use when a change needs a verdict - a pull request, a branch or local edits - or when asked to review, re-review after fixes, or check code before it is merged. Gives a summary, findings on exact lines with cause and fix, and a verdict tied to one commit. Not for judging a whole system's design (pdz-architecture), fixing the findings (pdz-cooking) or merging (pdz-shipping).
license: MIT
metadata:
  owns: verdict
  version: 0.1.0
---

# pdz-reviewing

Judges one change, and attaches the verdict to the commit that was judged. A review states only what it can show. Each finding names its line, the situation where it breaks, its cause and a fix.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

One of:
- a pull request number;
- a branch, compared with its base;
- the local changes (`git diff` plus staged changes).

When they exist, also read: the spec and plan the change serves, the repo's `AGENTS.md`, and the decisions in `docs/decisions/` that the changed code touches.

## Output

1. **Summary**, in the format of [the summary template](assets/review-summary.md):
   - what changed and why;
   - how it was checked;
   - the verdict;
   - a table of findings by severity;
   - what was not checked.
2. **Line findings**, each with: file, line or lines, severity, problem, when it happens, cause, proposed fix, and the test that would catch it.
3. **Verdict**:
   - `ready`: no must-fix finding;
   - `must-fix`: at least one;
   - `cannot-verify`: the change could not be built or run, so nothing can be claimed.

   The verdict names the exact commit it judged.

Where it goes:
- **Pull request:** `pdz post-review --input review.json` posts the summary and line comments as one review, with the verdict marker the merge gate reads.
- **Branch or local changes:** print the summary and findings in the conversation. Nothing is posted.

## Severity

| Severity | Means | Blocks the merge |
|---|---|---|
| must-fix | Wrong result, data loss, a security hole, a broken contract, a test that cannot fail, or a spec story not met | yes |
| should-fix | Works today but will break or mislead: a missing edge case, an unclear error, a gap in tests | no, but answer it |
| nit | Taste or tidiness | no |

A nit is summary only: `post-review` writes it into the review summary under `### Nits`, never into a line thread, so it does not hold the merge gate open. It still counts in the count line and the findings table.

## Stages

### 1. Pin what is judged

- **Pull request:** update the branch onto `main` FIRST (for example `gh pr update-branch <n>`, or ask the author to bring it up to date), then review the final head: `gh pr view <n> --json headRefOid,baseRefName,files` and `gh pr diff <n>`. Record the head commit after the update; every finding and the verdict are about that final head commit, never an older one.
- **Re-review after fixes:** read the previous review, then judge only what changed since its commit (`git diff <old>..<new>`) and whether each old finding is really fixed. Do not reopen what was settled, unless the new code changes it.
- **Large change** (over about 800 changed lines): list the files by risk and review the riskiest fully. Say in "Not checked" what you skimmed.

A verdict is tied to the commit it judged. When `.pdz/config.json` sets `carryVerdictOverBaseMerge` true, the merge gate may carry a `ready` agent verdict to a later head that only cleanly merged the base branch with the same patch against base; a rebase, force-push, conflict resolution, new commit or added or dropped file still needs a new verdict on the final head.

### 2. Context

- Read the spec stories and the plan task.
- Read the code around each change, not only the diff: callers of changed functions, the tests, and the config the change reads.
- Run the tests when you can. A claim such as "this breaks X" is far stronger when you ran it.

### 3. Two looks

Make two separate passes. Use two fresh agents if you can: a subagent each in Claude Code or Codex. If you cannot start agents, make the passes one after the other, and say so under "Not checked".

- **Spec look:** does the change do what the spec and plan ask, completely, including errors and empty states? What did it add that nobody asked for?
- **Code look:** walk [the checklist](references/checklist.md):
  - correctness;
  - security;
  - data and migrations;
  - concurrency;
  - errors;
  - tests;
  - public contracts;
  - performance;
  - docs;
  - repo rules.

Only report what this change introduces or makes worse. Older problems go in a separate short list at the end, marked "already there".

### 4. Prove each finding

For every must-fix and should-fix finding:

- Write the situation that triggers it: the input, the state, and what goes wrong.
- Show it when you can: a failing test, a command and its output, or a line of the spec it contradicts.
- Then a second agent, or you in a second pass, tries to prove it wrong. If it cannot be triggered, drop it, or lower it to a question in the summary.
- Run experiments in a copy under a temporary folder, never in the worktree under review. Never export `GIT_*` variables in a shell that touches a real repo: git then acts on that repo, whatever folder you are in.

A finding with no line and no trigger is not posted. A problem that belongs to no changed line, such as a missing test, a caller that was not updated or a deleted safeguard, still goes into `comments`, and can still be must-fix. Give it the real line the problem is on: the call that was not updated, the function that has no test, or line 1 of a file that should exist or should change. Do not move it onto a nearby changed line to get it posted inline. A `nit` never becomes a line comment: `post-review` puts it in the summary under `### Nits`. A must-fix or should-fix comment is posted inline only when its line is part of the diff; any other goes into a "Findings outside the changed lines" section and is counted, so the count line and the findings table agree. Do not write it into the summary by hand. A `suggestion` block can only be applied inline, so give the fix in words for these.

### 5. Write

- One comment per problem. Do not repeat it on every line where it shows.
- Write [the comment format](assets/line-comment.md). The proposed fix is concrete: code, or the exact change in words.
- Plain words. No praise padding, no "consider maybe". If you are unsure, say what you are unsure of.
- Build `review.json` in a temporary folder, outside the repo and its worktrees:

```json
{ "repo": "owner/name", "pr": 12, "commit": "<head sha>", "verdict": "must-fix", "reviewer": "agent",
  "summary": "<summary markdown>",
  "comments": [{ "path": "src/a.ts", "line": 40, "startLine": 38, "side": "RIGHT", "severity": "must-fix", "body": "<comment>" }] }
```

  Use `"reviewer": "bot"` when you run as the repo's review bot. A review with no findings has `"comments": []`; that is valid, and so is a review of only nits, which posts no inline comments.
- Run `pdz post-review --input review.json --dry-run --json` and read the payload it would send, then post without `--dry-run`. If the pull request moved to a new commit meanwhile, the script refuses: review again.
- The review is always posted as a plain comment review, never "approve" or "request changes": an author cannot approve their own pull request. The verdict lives only in the marker line, which is what the merge gate reads.

## Rules that do not bend

- Never approve what you did not read. If part was not read, the summary says which part.
- Never change the code under review. Fixing is pdz-cooking's job.
- A score or a count never decides the verdict on its own. The verdict follows the must-fix findings.
- Never post secrets or personal data from the code into a comment. Name the file and line instead.
- Write any text that goes to GitHub or git into a file with a literal (single-quoted) here-string or a file tool, and pass it with `--body-file`, `-F body=@file` or `git commit -F`. Never inline Markdown with backticks in a double-quoted string; post comments with `pdz post-comment`.

## Report

In the conversation: the verdict, the number of findings by severity, a link to the posted review (when on a pull request), and the commit judged.
