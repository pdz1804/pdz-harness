---
name: pdz-setup
description: Use when a new repo should start out right, or an existing repo should be brought up to the standard - docs, decisions, specs, test map, hooks, CI with one gate job, security checks, templates and branch rules - or when a repo's hooks, CI or branch rules must change. Not for designing the software itself (pdz-architecture) or for feature work (pdz-cooking).
license: MIT
metadata:
  owns: repo-setup
  version: 0.1.0
---

# pdz-setup

Gives a repo what the standard asks for its kind of repo, without breaking what already works. The standard is in [the repo standard](references/standard.md); the CI recipes are in [the CI recipes](references/ci-recipes.md); the hook recipes are in [the hook recipes](references/pre-push.md).

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A folder: empty, or an existing repo.
- For a new repo: its name and whether it is public. Without an answer, use the folder name and private.

## Output

- A pass/fail list from `pdz repo-check`, before and after.
- The missing files, hooks, CI and `.pdz/config.json`:
  - new repo: added in the first commit;
  - existing repo: added in one pull request.
- Branch rules on the main branch, once CI is green.
- A short report page.

## Stages

### 1. Look

1. Run `pdz repo-check --json` and keep the result as "before".
2. Read the README, `AGENTS.md`, the CI files, the hooks and the package or build files.
3. Note the languages, the package managers, the test runners, and what already runs in CI.

A working tool is never replaced just because another one is listed. Add only what is missing.

### 2. Kind of repo

Choose the kind:

| Kind | When |
|---|---|
| docs | no code that runs |
| small | a script or library |
| app | a backend, a frontend, or both |

Record it in `.pdz/config.json`, from [the config template](assets/pdz-config.json). The owner can change the kind in the pull request.

Fill in the config:
- `requiredChecks`: the CI job names that must pass;
- `reviewBot`: true when the owner has a review bot in `~/.pdz/settings.json` and wants it on this repo;
- `worktreeSafeIgnored`: build output and cache folders that are safe to delete with a worktree. Plain names, read like `.gitignore`: `node_modules/` matches that folder at any depth; `/dist/` or `frontend/dist/` only that path from the root; a trailing slash means folders only. Globs (`*.pyc`) and `!` are not supported and cover nothing.

### 3. Fill the gaps

Work through the failed items of `repo-check`, in this order. Use the templates in `assets/` and adapt them to the repo's language and tools.

1. **Start:**
   - README: what it is, install, run, test;
   - licence;
   - `.editorconfig`, `.gitattributes`;
   - a tool version file;
   - one command to set up and one to check everything.
2. **Rules:**
   - `AGENTS.md` from [the template](assets/AGENTS.md), under 200 lines;
   - `CLAUDE.md` containing only `@AGENTS.md`;
   - `docs/decisions/`, `docs/specs/`, `plans/`;
   - `docs/architecture/` with an overview (for app; ask pdz-architecture to write it) and the test map `docs/architecture/tests.md` (ask pdz-testing to write it). While either skill is not installed, write that file here.
3. **Hooks:**
   - pre-commit runs fast checks only: format, lint, secret scan, tests of changed files. Keep it under 10 seconds.
   - commit-msg checks Conventional Commits.
   - pre-push runs types and unit tests. It starts with `unset $(git rev-parse --local-env-vars)`, because git points `GIT_DIR` at the repo while a hook runs and tests that make their own repos would use it. Offer the fast tier from [the hook recipes](references/pre-push.md): pre-push runs only the tests of changed files, and the full suite is left to CI. Keep the full tier only while it fits the hook time limit.

   Use the repo's hook manager if it has one, or a `.githooks/` folder with `git config core.hooksPath .githooks`.
4. **CI**, from [the CI recipes](references/ci-recipes.md):
   - one workflow, with no `paths:` filter on pull requests;
   - every job has a time limit;
   - actions pinned by commit SHA;
   - `permissions: contents: read` at the top;
   - a secret scan, a dependency scan, a workflow scan;
   - every command on the test map;
   - one `gate` job with `if: always()` that fails unless every other job passed.
5. **Templates:**
   - pull request template from [the template](assets/pull_request_template.md);
   - issue forms;
   - `.github/dependabot.yml`;
   - `SECURITY.md` for a public repo.
6. **Release notes:** a `docs/releases/` folder and a `CHANGELOG.md` when the repo ships releases.

### Tracking (ask once)

The default is `"tracker": "files"` in `.pdz/config.json`: the plan holds each task's `todo` or `done`, and git shows the rest. Ask the owner whether to use GitHub issues instead. Never write the old `tracking` key; `repo-check` warns about it. To switch the mode later, change the one `tracker` value (`pdz track sync` keeps rows already marked done, and warns about a done row whose issue is still open). When `github`:
- set `"tracker": "github"` in `.pdz/config.json`;
- run `pdz track labels`;
- add [the task form](assets/issue-task.yml) as `.github/ISSUE_TEMPLATE/task.yml`, and bug and feature forms;
- add [the status workflow](assets/clear-status.yml) as `.github/workflows/clear-status.yml`, so a closed issue drops its `status:` label;
- add [the status writer](assets/status.yml) and [review signal](assets/status-signal.yml) as `.github/workflows/status.yml` and `.github/workflows/status-signal.yml`. Keep both files byte-for-byte identical to these assets and follow the [milestone status setup](references/milestone-status.md) to set the harness revision;
- add `Closes #` to the pull request template (only for `github`; leave it out for `files`);
- offer `pdz track board`.

### 4. Commit

- **New repo:**
  1. Run `git init -b main`.
  2. Create it on GitHub: `gh repo create <owner>/<name> --private|--public --source . --push` happens after the first commit.
  3. The first commit, with everything above, is the only commit that goes straight to main.
- **Existing repo:** hand the changes to pdz-cooking as one task. It works in a worktree and opens a pull request titled `chore: bring the repo up to the standard`.

### 5. Protect the main branch

Only after CI has passed once on main, so that the gate job exists:

1. Fill [the ruleset](assets/ruleset.json), setting `required_status_checks` to the gate job's name.
2. Apply it: `gh api repos/<owner>/<name>/rulesets --method POST --input ruleset.json`.

It asks for a pull request, a passing gate, resolved threads, no force push and no deletion of main. Required approvals stay at 0 for a repo with one person, because nobody can approve their own pull request; the merge gate and the review take that place.

Branch rules on a private repo need a paid GitHub plan. Without one, say so in the report; the merge gate still refuses unsafe merges.

### 6. Check

- Run `pdz repo-check` again. Every required item passes, and every "to review" item is listed for the owner.
- CI is green on the setup pull request, or on main for a new repo. Read the logs, not only the ticks: `pdz merge-gate --pr <n>`.
- `gh api repos/<owner>/<name>/rulesets` shows the rule.

## Report

A table of each area, before and after. Then the items that need judgement, and what the owner must do by hand (for example, turning on private vulnerability reporting). Publish it as a reading page:
1. `pdz page build <report.md>`, then `pdz page check`.
2. Publish the page where you can (an Artifact in Claude). Elsewhere, give the HTML file.
