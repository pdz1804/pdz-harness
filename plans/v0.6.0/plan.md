---
title: v0.6.0, approvals, verdict carry-over and release hardening
status: done
release: v0.6.0
created: 2026-12-21
updated: 2026-12-21
specs: [0001, 0003]
decisions: []
---

# v0.6.0: approvals, verdict carry-over and release hardening

Goal: close the v0.5.1 review findings and ship the v0.6.0 changes without loosening the merge gate or the lead's stop rules: owner-recorded standing approvals, an opt-in verdict carry-over across a clean base merge, faster gate runs, a bot-review switch, stacked pull requests, safe Markdown posting, and worker and push guidance.

Why: parallel waves sent every pull request back to review after each base merge, unattended runs had no way to record the owner's up-front approval, the gate gave no progress output, split tasks blocked on a linked issue, and PowerShell corrupted Markdown posted from double-quoted strings.

v0.5.1 and v0.6.0 shipped together as v0.6.0: the v0.5.1 fixes merged first and the v0.6.0 work landed on main before the tag, and no v0.5.1 tag exists.

## Scope

| Issue | Milestone | Call | What ships |
|---|---|---|---|
| #85 | v0.5.1 | in | `install` removes manifest-owned skills and agents the repo no longer ships, refusing anything changed by hand |
| #86 | v0.5.1 | in | `track status` scopes derived review state to this repository and ignores cross-repository closing references and fork pull requests |
| #87 | v0.5.1 | in | `track check` and `track status` refuse truncated merged and open pull request lists instead of passing silently |
| #88 | v0.5.1 | in | `private-check` reports files over 2 MB or with NUL bytes as skipped in the human and `--json` output |
| #89 | v0.5.1 | in | `worktree remove` keeps the registry entry when the branch delete fails so a re-run can finish |
| #90 | v0.5.1 | in | `repo-check` falls back to `isPrivate` on older `gh` and reports `gh too old: cannot read repository visibility` when neither works |
| #91 | v0.5.1 | in | one strict paginated JSON parser in `scripts/lib/`, shared by `merge-gate`, `post-review`, `track` and `private-check --published`; truncation throws for all |
| #92 | v0.5.1 | in, test | a test compares the three status workflow files with the `pdz-setup` assets byte for byte |
| #93 | v0.5.1 | in | files mode searches pull requests once per state for all task branches instead of twice per task |
| #94 | v0.5.1 | in | `worktree create` names a missing `origin` and accepts `--no-fetch` to branch from the local base with a stale-base warning |
| #95 | v0.5.1 | in, docs | README, `AGENTS.md` and the test map list what `npm run check` covers and the three extra CI jobs |
| #96 | v0.5.1 | in, docs | README install, upgrade and uninstall lines pinned to the released tag, with `#main` as the opt-in |
| #97 | v0.5.1 | in | malformed `knownLogLines` entries name the bad entry and key, an unreadable README is a FAIL row, `AGENTS.md` drops the missing guides path |
| #57 | v0.6.0 | in, opt-in | `carryVerdictOverBaseMerge` carries a ready agent verdict across a clean base merge when the patch against base and the required checks are unchanged; file mode changes are not checked |
| #59 | v0.6.0 | in, owner-recorded | `ownerLogin` and `standingApprovals` settings with `pdz approvals add\|list\|check` for `release` and `login` steps, written only from the owner's terminal |
| #78 | v0.6.0 | in, progress and `--no-logs` | `merge-gate` prints one progress line per step on stderr and `--no-logs` skips the CI-log read |
| #79 | v0.6.0 | in | `botReview` is `"on"` or `"off"` in config or settings; `"off"` drops the bot reason and notes `bot review off by config` |
| #81 | v0.6.0 | in, skill docs | `pdz-cooking` small-context worker guidance and the headless runner recipe |
| #82 | v0.6.0 | in, skill docs and hook | detached push guidance and the `pdz-setup` fast changed-file pre-push tier |
| #84 | v0.6.0 | in, guidance only | lead push queue serializes pushes, one per machine; no `pdz push-queue` command |
| #114 | v0.6.0 | in | `Refs` and `Part of` count as a linked issue in the gate and as an open pull request in the tracker; stacked pull request guidance |
| #116 | v0.6.0 | in | `pdz post-comment` text check and byte re-read, the same check in `post-review`, and the file-based posting rule in the skills |

## Release check

| Check | How |
|---|---|
| Each milestone's changes are in the notes | read `docs/releases/v0.6.0.md` against the issues and the code |
| Install | install into an empty home; `skill-check`, `repo-check` and `private-check --all --history` pass |
| Release body | `pdz release-notes v0.6.0` output has no front matter and tag links; the published release matches |
| Two milestones in one release | no v0.5.1 tag exists; the v0.6.0 notes and changelog say both milestones ship here |
