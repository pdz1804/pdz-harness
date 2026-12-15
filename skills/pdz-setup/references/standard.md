<!-- Copied from docs/specs/0002-repo-standard.md by the harness; a test keeps the two equal. -->
---
id: 0002
title: The repo standard
status: proposed
version: 1.2
created: 2026-12-12
updated: 2026-12-15
target_release: v0.1.0
---

# The repo standard

What `pdz-setup` checks and adds. **Required** fails the check. **Recommended** warns. **When it applies** is checked only when its condition is true, so a small repo does not carry paperwork it has no use for.

## Kinds of repo

`pdz-setup` proposes a kind, writes it to `.pdz/config.json`, and the owner can change it in a pull request. An item that does not fit the kind is listed as "not needed", with the reason.

| Kind | Example | Leaves out |
|---|---|---|
| Docs | notes, a website of plain pages | type check, all tests except links and spelling, the architecture page |
| Small | a script, a small library | one paragraph in the README is the architecture page. Tests depend on what it does: one that talks to a database, a service or a browser needs the integration, contract or end-to-end tests for that |
| App | backend, frontend, or both | nothing, except items whose condition is not true |

Never left out: secret scan, dependency scan when there are dependencies, the gate job, a protected main branch.

## A new repo, step by step

A repo cannot be protected before it has a main branch and a working check. `pdz-setup` creates the git repo, asks for the name and whether it is public, and creates it on GitHub. The first commit (README, licence, `AGENTS.md`, hooks, CI) goes straight to main, once. When CI is green, main is protected. Everything after that is a pull request.

## The test map

`pdz-testing` writes `docs/architecture/tests.md` (`pdz-setup` does while that skill is not installed), and `pdz-setup` runs each of its commands in CI. It holds, for backend, frontend, integration, contract and end to end, the command that runs it, where it runs and how its shards are joined. "Not needed" needs a reason. CI runs every command on the map, and the check fails when the map names a command that no job runs.

| When | What runs | Limit |
|---|---|---|
| Commit | format, lint, secret scan, tests of the changed files | 10 s |
| Push | types, all unit tests | 60 s |
| Pull request | everything on the map, build, safety checks | 5 min |
| Main | the same, then the smoke test of the build | 10 min |
| Every night | dependency scan, full browser list | none |

The commit step stays short so that nobody is tempted to skip it. The whole map runs on the own computer before a pull request is opened.

## Where things live

| Question | Place | Changes when |
|---|---|---|
| Why did we choose this? | `docs/decisions/NNNN-title.md` | a choice is hard to undo. Never rewritten: a newer one replaces it |
| What are we building, for whom? | `docs/specs/NNNN-name.md` | the scope changes. Has a version and dates |
| How and when do we build it? | `plans/vX.Y.Z/` | work moves. One folder per release |
| What does the system look like now? | `docs/architecture/` | a change alters the structure |
| What did people get? | `docs/releases/vX.Y.Z.md` | a release goes out |
| How do I work here? | `AGENTS.md`, under 200 lines. `CLAUDE.md` only imports it | a rule changes |

Each fact is written in one place and linked from the others.

## The list

| Area | Item | Level | How a script checks it |
|---|---|---|---|
| Start | README: what, install, run, test | Required | headings exist |
| Start | One command to set up, one to check everything | Required | CI runs both |
| Start | Fixed tool versions | Required | version file exists |
| Start | Example settings file | When the app reads settings | names match the code |
| Start | `.editorconfig`, `.gitattributes` | Required | files exist |
| Rules | `AGENTS.md`, decisions, specs, plans | Required | folders, front matter, links |
| Rules | Architecture page with the parts and the main flow | By kind of repo | names real folders; a change to a named path without a change to its page warns |
| Rules | Import rules between parts | Recommended | an architecture test for the language |
| Code | Formatter, linter, type check where the language has one | By kind of repo | CI jobs ran |
| Code | Comments say why, never what. No dead code, no TODO without a link | Required | a scan for the last two; review for the first |
| Code | Error handling: what is retried, what the user sees, nothing swallowed | Required for apps | linter rules, review |
| Tests | Unit, integration and contract tests | By kind of repo | every command on the test map has a CI job that ran |
| Tests | End-to-end tests for the main user journeys | When there is a user interface | the test map names them |
| Tests | Smoke test of the built or deployed version | When something is released | the release step runs it |
| Tests | A bug fix comes with a test that failed before it | Required | review |
| CI | One required gate job that waits for every other job | Required | workflow scan |
| CI | The time limits above | Recommended | measured and reported |
| CI | Shards, only when a suite takes over 5 minutes | When it applies | measured |
| CI | A flaky test fails the run and gets a ticket | Required | runner setting |
| CI | An expected error in a test is marked; any other error in a log fails | Required | log reader |
| Safety | Secret scan on commit and in CI | Required | hook and job exist |
| Safety | Dependency updates and a vulnerability scan | Required | config and job exist |
| Safety | Code scan | Public repos, or a paid plan | job exists |
| Safety | Actions pinned by commit, read-only token by default, workflow scan | Required | workflow scan |
| Safety | `SECURITY.md`, licence, third-party notices | Public repos | files exist |
| Safety | Short threat list | When there is login, money or personal data | file exists |
| Flow | Conventional commits, one template for pull requests and issues | Required | commit hook, files |
| Flow | A closed issue loses its status label | When work is tracked in issues | workflow scan |
| Flow | Protected main branch: pull request, gate, resolved comments, no force push | Required | GitHub rules |
| Flow | Versions, changelog, release notes for every release | When something is released | tag matches notes |
| Run | Logs, health check, the way to undo a release | When something is deployed | the release step uses them |
| Run | Database changes that old and new code can both use | When there is a database | review |
| Run | API compatibility and how long old versions live | When others call the API | contract check |
| Quality | Accessibility, speed limits, languages | When people use the interface | tools where they exist |
| Quality | Personal data: what is kept, for how long, how it is deleted | When there is personal data | file exists |
| Learn | A short note after a real failure, plus the check that stops it | After a failure | the note links a test or rule |

Left out on purpose for a one-person repo: code of conduct, two reviewers, release signing, feature switch services. `pdz-setup` offers them when a second person contributes.
