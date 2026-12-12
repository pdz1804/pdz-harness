---
title: What we learned before planning
created: 2026-12-12
---

# What we learned before planning

Four studies: one toolkit already in use, well-known public skills, repo and CI practice, and wider engineering practice. Read on 2026-12-12.

| What we found | What we do with it | Source |
|---|---|---|
| A skill needs a `name` equal to its folder and a `description`. Only the description is always loaded, the body under 500 lines is loaded on use | Short skills, details in `references/`, only standard fields | [Agent Skills specification](https://agentskills.io/specification) |
| When the description tells the steps, the agent follows the description and skips the skill | Descriptions say when to use a skill and when not, never how it works | [superpowers, writing skills](https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md) |
| Codex reads `~/.agents/skills`, Claude Code reads `~/.claude/skills` | One source folder, linked into both | [Codex](https://learn.chatgpt.com/docs/build-skills), [Claude Code](https://code.claude.com/docs/en/skills) |
| A folder link works for Claude Code on Windows. Not tested in Codex | Tested first in phase 6 | Seen on our own computer |
| One kit had four skills that review a pull request and different rules for committing | Decision 0001 | Our study of an installed kit |
| Good kits put mechanical steps in scripts and keep a fresh agent per task | Decision 0002, cooking stages 4 and 6 | [superpowers, subagent-driven development](https://github.com/obra/superpowers/blob/main/skills/subagent-driven-development/SKILL.md) |
| Review against the spec and review against the code rules find different things | Two separate looks in `pdz-reviewing` | [mattpocock, code review](https://github.com/mattpocock/skills/blob/main/skills/engineering/code-review/SKILL.md) |
| A job skipped by a workflow path filter stays pending and blocks the merge. A job skipped by `if` counts as passed | One workflow, one gate job, filters inside it | [GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks) |
| Playwright, Vitest, Jest and pytest can all be split into shards. Each shard repeats the setup | Shards only above 5 minutes. The number is our own estimate, not from a source | [Playwright](https://playwright.dev/docs/test-sharding), [Vitest](https://vitest.dev/guide/improving-performance), [pytest-split](https://pypi.org/project/pytest-split/) |
| Code scan, dependency review and secret scanning are free for public repos and paid for private ones | Free tools are the base, GitHub's are added where they are free | [GitHub](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security) |
| `CLAUDE.md` hides `AGENTS.md` unless it imports it | `CLAUDE.md` is one line | [Claude Code](https://code.claude.com/docs/en/memory) |
| Public health checks expect a way to report a security problem, releases with notes, tests with instructions | In the standard | [OpenSSF badge](https://www.bestpractices.dev/en/criteria/0), [Scorecard](https://github.com/ossf/scorecard/blob/main/docs/checks.md) |

## The kits side by side

| Kit | Strong at | Weak at, for us |
|---|---|---|
| superpowers | a fresh agent per task, scripts for mechanical steps, tests for skills | no repo standard, no release step that tests the released version |
| mattpocock/skills | small skills that combine, review split in two | little about CI and releases |
| spec-kit | spec first, and the spec is what a review checks against | tied to its own folder |
| gstack | a step cannot finish without its output | large, many roles |
| the kit in use | strict questions before work, evidence for each finding | skills overlap, gates in prose, worktrees never cleaned up |

Not settled: whether one review call accepts line ranges for several comments. The page we read describes an older form. Tried on a scratch repo in phase 5.
