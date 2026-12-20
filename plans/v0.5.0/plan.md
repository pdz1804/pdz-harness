---
title: v0.5.0, merge gate and release hardening
status: done
release: v0.5.0
created: 2026-12-20
updated: 2026-12-20
specs: [0001, 0003]
decisions: []
---

# v0.5.0: merge gate and release hardening

Goal: close the gate, private-check and release gaps found in a full GitHub-mode release (issues #55, #56, #58, #60, #61, #62, #63 and the documentation half of #80), without relaxing any safety property of the merge gate.

Why: the first tracked-app release hit each gap by hand: a bot trailer blocked every worktree, nits cost review rounds, a guarded job with no tests passed the gate, the release page showed front matter, and the gate could not run outside the clone.

## Scope

| Issue | Call | What ships |
|---|---|---|
| #55 | in | `private-check` ignores GitHub's own bot trailer addresses only; findings in history name their commit |
| #56 | in, local only | `private-check --published` reads a mirror clone plus issue, comment, review and release text with the owner's words. It refuses to run in CI |
| #58 | in, reviewer side | nits go to the review summary, never into a thread. The gate's unresolved-thread rule is unchanged |
| #60 | in | `pdz release-notes` prints a release body with the front matter removed and relative links made absolute at the tag |
| #61 | in, `--repo` half | with `--repo`, the gate reads `.pdz/config.json` from the pull request's base branch on GitHub, never from the current folder or the head. A per-call timeout gives a clear error |
| #62 | in | a required job whose steps were skipped and that ran nothing real is blocked, with a config escape hatch |
| #63 | in, docs | the release preparation pull request carries `no-issue` or is a plan task; the shipping skill and spec say so |
| #80 | docs half | update the branch first, then review the final head |
| #57 | out | carrying a verdict over a base merge relaxes "a verdict exists for this exact commit". Needs an owner decision and its own decision record |
| #59 | out | standing approvals relax the lead's stop rule for login and release steps. Needs an owner decision on where the record lives |
| CI words (#56), gate progress, parallel fetch and --no-logs (#78) | out | secrets in Actions and gate speed are separate work. The per-call timeout of #61 stays in |

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | Contract: stories for the gate, private-check and release-notes changes (#55, #56, #58, #60, #61, #62, #63; #80 is skill prose only and needs no story) | docs/specs/0001-coding-harness.md, docs/specs/0003-work-tracking.md | - | npm run check | each in-scope row has a story with its done-when; the merge gate rules that exist only in code and README are written down; spec 0003 names the release preparation pull request next to the plan-update pull request (`no-issue`, or a plan task) | #99 |
| T2 | private-check: bot trailer exemption and commit sha (#55) | scripts/private-check.mjs, tests/checks.test.mjs | - | tests/checks.test.mjs | only a `Signed-off-by:` or `Co-authored-by:` trailer whose name ends `[bot]` and whose address is GitHub's own support address or a GitHub noreply address is exempt, on any ref; the same trailer without `[bot]`, with another address, or a bot with a real person address still blocks; the filter runs before masking; a history finding names its commit; each case failed before the fix; an optional allow-list of exact addresses is out of scope for this release | #100 |
| T3 | merge-gate: `--repo` reads config from the base branch, call timeout (#61) | scripts/merge-gate.mjs, scripts/lib/cli.mjs, tests/merge-gate.test.mjs | - | tests/merge-gate.test.mjs with a fake runner | from a folder that is not a git repo the gate reads `.pdz/config.json` from the pull request's base branch through the contents API, never the head or the current folder; a missing or bad config blocks; a hung `gh` call ends with a named error; progress, parallel fetch and `--no-logs` stay with #78 | #101 |
| T4 | Nits go to the summary; update the branch before review (#58, #80 docs half) | scripts/post-review.mjs, tests/post-review.test.mjs, skills/pdz-reviewing/SKILL.md | T1 | tests/post-review.test.mjs, skill-check | a nit never becomes a thread and appears in the summary under a `### Nits` heading; the count line is unchanged; a review of only nits has no comments and is valid; a should-fix on a changed line is still a thread; the gate's unresolved-thread rule is untouched (the existing gate test with a ready verdict and an unresolved thread covers it); the skill says update the branch first and review the final head, and that a nit is summary only | #102 |
| T5 | merge-gate: skipped steps cannot pass (#62) | scripts/merge-gate.mjs, tests/merge-gate.test.mjs, skills/pdz-setup/assets/pdz-config.json, skills/pdz-setup/references/ci-recipes.md | T1, T3 | tests/merge-gate.test.mjs | a required GitHub Actions job whose only completed steps are boilerplate and that has a skipped step blocks and names the steps; a matrix job with some skipped steps and real steps passes; a job with all real steps passes; the escape hatch passes; a check that is not GitHub Actions is ignored; a failed steps call blocks with a next step like unreadable logs; jobs of one run are read in one call; the config key is documented | #103 |
| T6 | `private-check --published` (#56, local only) | scripts/private-check.mjs, scripts/lib/published.mjs, tests/private-published.test.mjs | T2 | new tests with a fake `gh` and a temp bare repo | a word in an issue, comment, review, release body or old commit blocks; clean data passes; a failed page is an error, never clean; `CI` or `GITHUB_ACTIONS` refuses; output is masked; the words are never read from a repo file | #104 |
| T7 | `pdz release-notes`, the release preparation pull request rule, and the shipping skill (#60, #63, #56 and #80 docs half) | scripts/release-notes.mjs, scripts/pdz.mjs, tests/release-notes.test.mjs, skills/pdz-shipping/SKILL.md | T1, T4, T6 | new tests | front matter stripped and a body without it unchanged; `../../README.md`, `./x`, `docs/x` become tag URLs; `#a`, `https://` and `mailto:` untouched; image links; code fences untouched; a path that leaves the repo is refused; a missing notes file errors; the shipping skill uses the command, runs `pdz track labels`, names the `no-issue` rule for the release preparation pull request, says to run `private-check --published` before the first public release, and says to update the branch first and review the final head | #105 |
| T8 | Release docs | README.md, CHANGELOG.md, docs/releases/v0.5.0.md, docs/decisions/log.md, plans/v0.5.0/plan.md, package.json, .claude-plugin/plugin.json | T2, T3, T4, T5, T6, T7 | npm run check, install into an empty home | the documents name what ships and what was left out; every in-scope decision has its log row; the plan is marked done | #106 |

Run at the same time, at most three: T1 with T2 and T3, then T4 with T5 and T6, then T7, then T8. No pair in a group shares a file. T3 before T5 and T2 before T6 because they edit the same files; T4 before T7 because the shipping skill relies on the reviewing skill rule "update the branch first, review the final head".

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| A bot exemption hides a real leak | tests that a non-bot trailer and a different address still block | revert T2 |
| The skipped-step rule blocks a legitimate job | the gate names the step; the escape hatch is in config | add the job to the escape hatch or revert T5 |
| Reading config from the base branch changes which file the gate trusts | tests for a missing and a bad config | revert T3 |
| `--published` prints a private word in a log | masked output test; refuses in CI | revert T6 |

## Release check

| Check | How |
|---|---|
| Each issue's failing case now passes | run the example from each issue against the released scripts in an isolated home |
| Gate still strict | a pull request with an unresolved should-fix thread, a stale verdict and a failed check each blocks |
| Release body | `pdz release-notes v0.5.0` output has no front matter and tag links; the published release matches |
| Install | install into an empty home; `skill-check`, `repo-check` and `private-check --all --history` pass |
