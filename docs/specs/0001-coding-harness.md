---
id: 0001
title: One harness of coding skills for any repo
status: proposed
version: 1.8
created: 2026-12-12
updated: 2026-12-20
target_release: v0.1.0, v0.2.0, v0.3.0, v0.4.0, v0.5.0 and v0.6.0
---

# One harness of coding skills for any repo

## Problem

Coding agents follow written rules only when they remember them. Work gets merged with an unread review comment, plans and code drift apart, and two skills give different orders for the same step.

## Who it is for

One developer, or a small team, who works with Claude Code and Codex in many repos.

## User stories

| # | As the owner I want to | Done when |
|---|---|---|
| 1 | bring any repo, new or old, up to one standard | one command lists what is missing, and the skill adds it without breaking what works |
| 2 | start every feature from a written spec and a release plan | code work refuses to start without a plan file |
| 3 | hand over one task, or several at once | each task runs in its own worktree and ends as its own pull request; worktrees are removed after the merge |
| 4 | trust that a merge is safe | a script refuses to merge while a job is unfinished, a log has an unexplained error, or a review comment is open |
| 5 | read a review quickly | a summary first, then comments on the exact lines with problem, cause and fix |
| 6 | read plans, research and guides comfortably | each one is published as a formatted page, made from a Markdown source file, kept in the repo when the subject belongs to it |
| 7 | use the same skills in Claude Code and Codex | both tools list them and follow them from one source folder |
| 8 | never wonder which skill to use | each risky action has exactly one owner, and a test finds skills that overlap |
| 9 | pick a design pattern, or refactor, from a need and not from fashion | `pdz-architecture` offers a fit check and a Refactor mode (spec 0004, stories 1 to 6) |
| 10 | turn my repeated flows into reviewed skills | `pdz-improving` mines my own history and installs only what I approved (spec 0004, stories 7 to 14) |
| 11 | have a release show itself on GitHub | at release, `pdz-shipping` updates the repository description and topics from the release notes with `gh repo edit` |
| 12 | get a short status while agents or CI run, without asking | from the first hand-out until the work ends or stops on a blocker, a status arrives every 2 to 5 minutes (default 5; I may set a value in that range). The session I read reports it, using a timer the host offers (loop or cron); with no timer it says so once, then reports at every step it regains control. A change gives one small table (merged, in review, not started, release, blockers or red CI), no change gives one line. It is read from live state (git, pull requests, issues, CI), never from a worker's claim. A status check edits, merges and messages nothing. The timer is removed with the final report |
| 13 | trust that bot-authored commits do not block private-check in a clone | `private-check --history` exempts only a `Signed-off-by:` or `Co-authored-by:` trailer whose name ends `[bot]` and whose address is `support@github.com` or ends `@users.noreply.github.com` or `@noreply.github.com`, on any ref; the same trailer without `[bot]`, with another address, or a bot with a real person's address still blocks; the filter runs before masking; every history finding names its commit <!-- pdz-private-ok --> |
| 14 | check my private words on everything already published | `private-check --published [--repo owner/name]` runs locally only and refuses when `CI` or `GITHUB_ACTIONS` is set. It clones the public repo as a mirror into a temp folder outside the repo and reads issues, pull request titles and bodies, issue and review comments, release bodies, the repository description and old commits with the owner's words. A match in any of them blocks and clean data passes; output is masked; the words are never read from a repo file; a failed API page or git call is an error, never clean |
| 15 | read nits without another review round | a nit goes to the review summary under a `### Nits` heading and never becomes a thread; the count line is unchanged; a review of only nits has no inline comments and is valid; a should-fix on a changed line is still an inline thread; the merge gate's unresolved-thread rule is unchanged and never guesses severity from thread text |
| 16 | publish a release body that has no front matter and no broken relative links | `pdz release-notes vX.Y.Z [--repo owner/name]` prints the release notes body with YAML front matter removed and a body without front matter unchanged. Every repo-relative Markdown link and reference definition, image links included, becomes `https://github.com/<owner>/<repo>/blob/<tag>/<path>` at the tag; `#anchor`, `https://` and `mailto:` links stay untouched; code fences stay untouched; a path that leaves the repo is refused; a missing notes file errors |
| 17 | run the merge gate outside the repo against trusted config | with `--repo owner/name` from a folder that is not a git repo, the gate reads `.pdz/config.json` from the pull request's base branch through the GitHub contents API, never from the head or the current folder; a missing config blocks and an invalid tracker value in the fetched config still blocks; without `--repo` the local read stays. A `gh` call that runs past its per-call timeout ends with a named error instead of hanging |
| 18 | trust that a required job which ran nothing cannot pass | a required GitHub Actions job that has a skipped step and no completed real step outside the boilerplate steps (set up, checkout, setup tooling, post and complete) blocks and names the skipped steps; a matrix job with some skipped steps and at least one real step passes; a job with all real steps passes; the config escape hatch `stepsMayAllSkip` (a list of job names) passes; a check that is not GitHub Actions is ignored; a failed steps call blocks with a next step; the jobs of one run are read in one call |
| 19 | carry a ready agent verdict across a clean base merge without another review | with `carryVerdictOverBaseMerge` true in the base-branch config, a `ready` agent verdict from a trusted author on commit J is accepted for head H only when J is an ancestor of H, every commit in `base...H` that is not in `base...J` is a 2-parent merge whose first parent is the previous chain element and whose second parent is in base history, and `base...H` and `base...J` list the same file names, statuses, previous filenames and per-file patch after hunk-header line numbers are stripped, with line endings compared exactly (no CRLF/LF normalisation); rebases or force-pushes, amended commits, merges with other than 2 parents, a first parent outside the chain, a second parent outside base history, conflict resolutions, line-ending changes, added or dropped files, status or previous-filename changes, commits added after J that are not merges, missing or truncated patches, and a flag that is off or unreadable keep the older-commit block; file mode changes are invisible to the compare API and are not compared, so the flag is meant for repos where mode changes are caught by CI; the required checks must be green on H: a failed or missing required check refuses the carry, while a pending check leaves the result unfinished so `--wait` polls and the carry applies once CI is green; the bot rule is unchanged, and the gate prints `verdict carried from <J> over N base merge(s)` |

## Not in scope

- A hosted service or a user interface.
- Language-specific coding rules. The standard says what must exist, and the repo picks the tool.
- Replacing the review of a person where a team requires one.

## Skills

| Skill | One job | Input | Output | Not for |
|---|---|---|---|---|
| `pdz-setup` | Bring a repo up to the standard | a folder, empty or not | a pass/fail list, then the missing files, hooks, CI and branch rules | designing the system (`pdz-architecture`) |
| `pdz-spec` | Say what to build and for whom | an idea or a request | `docs/specs/NNNN-name.md` | how to build it (`pdz-planning`) |
| `pdz-planning` | Say how to build it, and in which release | a spec | `plans/vX.Y.Z/` | writing code (`pdz-cooking`) |
| `pdz-cooking` | Turn one or more planned tasks into pull requests | a plan, or tickets | code, tests and an open pull request per task | merging (`pdz-shipping`) |
| `pdz-reviewing` | Judge one change | a pull request, branch or local diff | a verdict, a summary and line comments | judging a whole system (`pdz-architecture`) |
| `pdz-shipping` | Merge, release, test what was released, undo it | an approved pull request | a merged change, a release, a pass/fail table | fixing what fails (`pdz-cooking`) |
| `pdz-understanding` | Explain anything to a reader | a repo, library, paper or idea | a guide whose claims point to their source | keeping repo docs current (`pdz-docs`) |
| `pdz-researching` | Answer an open question from several sources | a question | a report that marks proven and unproven | explaining one known thing (`pdz-understanding`) |
| `pdz-architecture` | Design a system, refactor an existing one in slices, or judge it; choose patterns by need | goals, or a repo | architecture pages, a pattern fit check, a migration path, decision records, ranked risks | judging one change (`pdz-reviewing`) |
| `pdz-ticketing` | Keep a plan's task state true: in the plan and git, or as issues when the tracker is `github` | a plan | milestone, issues, their state, an optional board | doing the work (`pdz-cooking`) |
| `pdz-leading` | Drive a goal from request to release | a goal or a release | tasks handed out, and a status table | a single step another skill owns |
| `pdz-debugging` | Prove a cause | a failure | the cause, and a test that fails because of it | shipping the fix (`pdz-cooking`) |
| `pdz-testing` | Design the tests and keep them fast | a repo or a feature | a test map, tests, and the number of shards to use | editing CI files (`pdz-setup`) |
| `pdz-docs` | Keep repo docs true to the code | a change, or a repo | updated README, AGENTS.md and architecture pages | a guide for learning (`pdz-understanding`) |
| `pdz-improving` | Find repeated flows in the owner's own agent history and propose skills, rules or edits | Claude and Codex logs on this computer | redacted candidates, drafts with evals, and an owner-approved install into the user skills folder | researching a question (`pdz-researching`), or editing a `pdz-*` skill (a pull request) |

## Who may do what

Each action has one owner. Every other skill hands over. `skill-check` enforces the actions listed in `skills/actions.json`; the rows about single documents are kept by review.

| Action | Owner |
|---|---|
| Create or change hooks, CI files, templates and branch rules | `pdz-setup` |
| Create or change a spec | `pdz-spec` |
| Create or change a release plan, including every task's Status mark when the tracker is `files` (one plan-update pull request per wave, asked for by the lead; task pull requests never edit the plan) | `pdz-planning` |
| Accept a decision record, or add an entry to the decision log | `pdz-planning`; `pdz-architecture` only drafts `proposed` records |
| Write the test map and choose the shard count | `pdz-testing`; `pdz-setup` wires each listed command into CI |
| Change the structure described in `docs/architecture/`, including a migration path and the pattern fit check | `pdz-architecture`; characterization tests go to `pdz-testing`, which owns the test map; `pdz-docs` only corrects text that no longer matches the code; `pdz-setup` asks for the first page |
| `AGENTS.md` | `pdz-setup` creates it, `pdz-docs` keeps it up to date; `pdz-improving` never writes it or any repo file, it hands rule proposals to `pdz-setup` or `pdz-docs` |
| Research that needs several sources | `pdz-researching`; its report becomes the plan's `research.md` |
| Create or change issues, labels, milestones and project boards | `pdz-ticketing` |
| Mine agent history and install a learned skill into the user skills folder (`improve`) | `pdz-improving`; `skills/actions.json` gets the row in the pull request that adds the skill |
| Create and remove worktrees | `pdz-cooking` |
| Commit, push, open a pull request, answer review comments | `pdz-cooking` |
| Give a verdict on a change | `pdz-reviewing` |
| Merge, tag, publish a release, undo a release | `pdz-shipping` |
| Publish a page for reading | the shared publishing step, called by the skill that owns the content |

## Merge gate rules

`merge-gate --pr <n> [--repo owner/name]` is ready only when every rule below holds; it is blocked when one fails, and unfinished while a check, a mergeability answer or a bot answer is still pending. When it cannot tell, it answers unfinished, never ready.

- A missing `.pdz/config.json`, or one whose tracker setting is invalid, blocks.
- The pull request is open, not a draft, has no merge conflicts, and is not behind its base branch.
- In `github` mode it links an issue in this repository with `Closes`, `Fixes`, `Resolves`, `Refs` or `Part of` followed by `#<number>` in the pull request body (case-insensitive), or carries the `no-issue` label; a bare `#<number>`, a cross-repository reference, and a keyword inside a code span or fence do not count, and only a closing keyword closes the issue.
- `requiredChecks` is not empty and every check named in it exists. A required check that has not started is unfinished up to 10 minutes after the head commit, then blocks. Every check run other than `gateJob` is judged: success and neutral pass; a skipped check blocks unless it has a reason in `skippable`; a check still running is unfinished; any other result blocks.
- Every GitHub Actions job log is readable. A log shorter than 20 lines is too short to trust and blocks. A log line with an error, warning, traceback, internal error or flaky count blocks unless it carries the expected-line phrase or matches a live `knownLogLines` entry; an expired entry blocks. A non-notice annotation on any completed check run counts the same way.
- Every review thread is resolved, outdated or not, and more than 100 threads blocks. Of a reviewer's reviews only the latest `APPROVED`, `CHANGES_REQUESTED` or `DISMISSED` per person counts; comment-only and pending reviews are ignored, and a latest `CHANGES_REQUESTED` blocks; when `humanApproval` is set, an approval from a non-bot person other than the author is also required.
- An agent verdict is pinned to the head commit: it must come from the author or a trusted reviewer, say `reviewer=agent`, name the exact head commit, and be `ready`. A verdict for an older commit, or a `must-fix` or `cannot-verify` verdict, blocks; no valid verdict blocks. With `carryVerdictOverBaseMerge` true in the base-branch config, a `ready` agent verdict on an ancestor commit J is carried to head H only when J is an ancestor of H, every commit in `base...H` that is not in `base...J` is a 2-parent merge whose first parent is the previous chain element and whose second parent is reachable from the base tip (`behind` or `identical`), and `base...H` and `base...J` list the same file names, statuses, previous filenames and per-file patch after hunk-header line numbers are stripped, with line endings compared exactly (no CRLF/LF normalisation); a missing or truncated patch refuses, as do a rebase or force-push, an amended commit, a merge with other than 2 parents, a first parent outside the chain, a second parent outside base history, a conflict resolution, a line-ending change, an added or dropped file, a status or previous-filename change, a non-merge commit added after J, and a flag that is off or unreadable. File mode changes are invisible to the compare API and are not compared, so the flag is meant for repos where mode changes are caught by CI. A carried verdict still needs the required checks green on H: a failed or missing required check refuses the carry, while a pending check leaves the result unfinished so `--wait` polls and the carry applies once CI is green; the bot rule is unchanged, and the gate prints `verdict carried from <J> over N base merge(s)`. When a review bot is configured, it must be asked after the head commit and answer after that with a bot verdict for the same head commit; a silent bot is unfinished for 30 minutes and then blocks.
- `--no-logs` skips the CI-log read: a failing check still blocks and says its logs were not read. `botReview` in `.pdz/config.json` or the user settings is `"on"` (default) or `"off"`; `"off"` drops the review-bot rule and notes `bot review off by config`, and any other value blocks naming the key.
- Only when ready does it print `gh pr merge <n> --squash --match-head-commit <head sha>`. The skipped-step rule of story 18 joins the check rules in the same release.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-12 | First version |
| 1.1 | 2026-12-15 | One writer named for each document |
| 1.2 | 2026-12-15 | Story 6: a page's Markdown source is kept in the repo only when the subject belongs to it |
| 1.3 | 2026-12-15 | v0.3.0: stories 9 and 10; `pdz-architecture` gains patterns and a Refactor mode; new skill `pdz-improving` and action `improve`; `pdz-planning` alone writes plan marks; `pdz-improving` never writes repo files |
| 1.4 | 2026-12-16 | v0.3.0: story 11, `pdz-shipping` updates the repository description and topics at release |
| 1.5 | 2026-12-16 | v0.3.0: the `pdz-ticketing` row names both tracker modes |
| 1.6 | 2026-12-17 | v0.4.0: story 12, the status cadence in chat while work runs |
| 1.7 | 2026-12-20 | v0.5.0: stories 13 to 18 (private-check bot trailers and `--published`, nits in the review summary, `release-notes`, `--repo` config from the base branch and the call timeout, skipped-step rule); merge gate rules written down |
| 1.8 | 2026-12-20 | v0.6.0: story 19, carry a ready agent verdict across a clean base merge when `carryVerdictOverBaseMerge` is true |
