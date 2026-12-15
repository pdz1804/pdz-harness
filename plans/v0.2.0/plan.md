---
title: v0.2.0, tracked work, a lead agent and a one-command install
status: in-progress
release: v0.2.0
created: 2026-12-15
updated: 2026-12-15
specs: [0001, 0003]
decisions: [0005, 0006]
---

# v0.2.0: tracked work, a lead agent and a one-command install

Goal: the owner gives one goal, the lead carries it to a release, and GitHub shows the truth at every step.

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| 1 | Track plans as milestones, issues and a board | scripts/track.mjs, scripts/lib/board.mjs, scripts/merge-gate.mjs | - | tests/track.test.mjs | a plan becomes issues once, and each has one state | #7 |
| 2 | Ticketing and leading skills, with three agents | skills/, agents/ | 1 | skill-check | every action has one owner and the lead owns none | #8 |
| 3 | Install on any computer with one command | scripts/install.mjs, package.json, .claude-plugin/ | 2 | tests/install.test.mjs, CI on three systems | npx puts skills and agents in place from a cache that then vanishes | #9 |
| 4 | Shared contract: owners, hand-overs and the decision log | spec 0001, skills/actions.json, pdz-leading, pdz-planning, pdz-setup, standard | 3 | skill-check, checks.test.mjs | no two skills write the same thing, and delegated decisions have one home | #11 |
| 5 | pdz-architecture skill | skills/pdz-architecture/ | 4 | skill-check | designs or judges a system and drafts decisions | #12 |
| 6 | pdz-testing skill | skills/pdz-testing/ | 4 | skill-check | writes the test map, tests and shard count | #13 |
| 7 | pdz-docs skill | skills/pdz-docs/ | 4 | skill-check | makes repo docs match the code again | #14 |
| 8 | pdz-understanding skill | skills/pdz-understanding/ | 4 | skill-check | explains a thing with claims that point to their source | #15 |
| 9 | pdz-researching skill | skills/pdz-researching/ | 4 | skill-check | answers a question and marks proven and unproven | #16 |
| 10 | pdz-debugging skill | skills/pdz-debugging/ | 4 | skill-check | proves a cause with a test that fails because of it | #17 |
| 11 | List the six skills and run the release check | README.md, CHANGELOG.md, AGENTS.md, docs/releases/v0.2.0.md, docs/architecture/overview.md, docs/decisions/log.md, docs/specs/0001-coding-harness.md, plans/v0.2.0/plan.md, tests/triggers/requests.json, skills/pdz-{architecture,cooking,debugging,docs,leading,researching,testing}/ | 5, 6, 7, 8, 9, 10 | npm run check, install into an empty home | every document names what ships, and an install lists all of it | #18 |
| 12 | Clear the status label when an issue closes | .github/workflows/clear-status.yml, skills/pdz-setup/, the repo-check script, tests/repo-check.test.mjs, tests/checks.test.mjs, docs/specs/0002-repo-standard.md, docs/releases/v0.2.0.md, CHANGELOG.md, docs/decisions/log.md, plans/v0.2.0/plan.md | 11 | tests/repo-check.test.mjs, workflow checks in CI | a closed task keeps no status label, with no step anyone has to remember | #27 |

Tasks 1 to 4 run one after the other. Tasks 5 to 10 share no file, so up to three run at once.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| GitHub changes the project or sub-issue commands | the board or sync command fails with gh's message | the issues stay; the board can be deleted |
| The gate refuses pull requests in a repo that does not want issues | "no linked issue" | set "tracking": false |
| An install overwrites someone's own files | install refuses and lists them | uninstall removes only what the manifest lists |

## Release check

| Check | How |
|---|---|
| install from GitHub | run the npx line into an empty home, then list skills and agents |
| tracked round trip | sync this plan, merge with Closes lines, run `track release v0.2.0` |
| board | `track board` after the owner grants the project scope |
