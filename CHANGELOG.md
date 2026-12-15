# Changelog

Every release has its notes in `docs/releases/`. This file lists them, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

- Fix: `worktree remove` unlinks junctions and symlinks in dependency folders without following them, and finishes a folder that git already forgot when it holds only unchanged tracked files (line endings aside) and marked dependency folders. See [the notes](docs/releases/v0.2.1.md).

## 0.2.0 - 2026-12-15

- v0.2.0 work: tracking on GitHub, a lead skill, three agents and a one-command install. Six more skills (`pdz-architecture`, `pdz-testing`, `pdz-debugging`, `pdz-docs`, `pdz-understanding`, `pdz-researching`) make 14 in all. A `decider` setting can settle open choices, logged in `docs/decisions/log.md`. See [the notes](docs/releases/v0.2.0.md).
- New: the `clear-status` workflow removes the `status:` labels when an issue closes, and `repo-check` asks for it where work is tracked in issues.
- Repo set up to its own standard: hooks, CI with one gate job, decisions, specs and the v0.1.0 plan.
- Skills, from their first real use: the review bot is asked once per commit and left alone while it works; an existing repo can adopt a minimal config; review drafts and experiments stay out of the worktree under review; how to run the script inside the harness repo and from Git Bash on Windows.
