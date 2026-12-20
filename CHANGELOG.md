# Changelog

Every release has its notes in `docs/releases/`. This file lists them, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.5.0 - 2026-12-20

- New: `pdz private-check --published [--repo owner/name]` runs locally, refuses in CI, and checks the repository description, issues, pull requests, comments, reviews, releases and old commits with the owner's private words. See [the notes](docs/releases/v0.5.0.md).
- New: `pdz release-notes vX.Y.Z [--repo owner/name]` prints a release body without front matter and with repository-relative links rewritten to tag URLs. `pdz-shipping` uses it to publish.
- Fix: `private-check --history` exempts only GitHub bot trailers with GitHub's own public addresses, filters before masking, and names the commit on each history finding.
- Fix: `post-review` writes nits into the review summary under `### Nits`, never into a line thread, leaving the merge gate's thread rule unchanged.
- Fix: with `--repo`, `merge-gate` reads `.pdz/config.json` from the pull request's base branch and times out a hung `gh` call with a named error.
- Fix: `merge-gate` blocks a required GitHub Actions job that has a skipped step and no successful real step, with the `stepsMayAllSkip` config escape hatch.
- Docs: `pdz-reviewing` and `pdz-shipping` say to update the branch first and review the final head; the shipping skill names the release preparation pull request rule and runs `pdz track labels` and `private-check --published`; specs record the gate rules and the v0.5.0 stories.

## 0.4.0 - 2026-12-17

- New: the lead reports status every 2 to 5 minutes while agents or CI run, using a timer in the owner's session and removing it when work ends.
- New: `pdz track publish [vX.Y.Z]` writes a live task and state table to GitHub milestones. The setup workflows from issue #70 refresh it on issue, pull request, review and scheduled events, with trusted review states and pinned harness code. See [the notes](docs/releases/v0.4.0.md).
- Fix: `pdz track check` says a recently closed issue may still be waiting for the status-label clearing workflow (#64).
- Fix: miner lint and redaction cover keyword credentials, invisible separators in private words, and additional home-folder spellings.
- Docs: specs, plans and decisions record the live status workflow and milestone publisher.

## 0.3.0 - 2026-12-16

- New: work is tracked in files by default, in the plan and in git; `"tracker": "github"` keeps issue tracking. `track status`, `check`, `move` and `release` work in both modes, and the setting is strict.
- New: `pdz-architecture` gains a design-pattern fit check and a Refactor mode that moves existing code to a new shape in safe slices.
- New: `pdz mine` and the `pdz-improving` skill turn repeated flows in your own agent history into skills you approved, making 15 skills. See [the notes](docs/releases/v0.3.0.md).
- Fix: `tests/checks.test.mjs` works when the repo path has a space.

## 0.2.1 - 2026-12-15

- Fix: `worktree remove` unlinks junctions and symlinks without following them, and finishes a forgotten worktree only when its current branch tip matches a merged pull request and its contents pass the guard. See [the notes](docs/releases/v0.2.1.md).

## 0.2.0 - 2026-12-15

- v0.2.0 work: tracking on GitHub, a lead skill, three agents and a one-command install. Six more skills (`pdz-architecture`, `pdz-testing`, `pdz-debugging`, `pdz-docs`, `pdz-understanding`, `pdz-researching`) make 14 in all. A `decider` setting can settle open choices, logged in `docs/decisions/log.md`. See [the notes](docs/releases/v0.2.0.md).
- New: the `clear-status` workflow removes the `status:` labels when an issue closes, and `repo-check` asks for it where work is tracked in issues.
- Repo set up to its own standard: hooks, CI with one gate job, decisions, specs and the v0.1.0 plan.
- Skills, from their first real use: the review bot is asked once per commit and left alone while it works; an existing repo can adopt a minimal config; review drafts and experiments stay out of the worktree under review; how to run the script inside the harness repo and from Git Bash on Windows.
