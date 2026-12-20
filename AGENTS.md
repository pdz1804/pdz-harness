# Working in pdz-harness

This repo is a kit of agent skills (`skills/pdz-*`) and the scripts they call (`scripts/`). It is public: see "Never commit" below.

## Commands

| Task | Command |
|---|---|
| First setup | `npm run setup` (turns on the git hooks) |
| All tests | `npm test` |
| Everything CI checks except three jobs | `npm run check`: `skill-check`, `private-check --all`, `repo-check` and `npm test` |
| List the commands | `node scripts/pdz.mjs --help` |
| Install the skills on this computer | `node scripts/pdz.mjs install` |
| Mine your own agent history for repeated flows | `node scripts/pdz.mjs mine mine`, then the `pdz-improving` skill |

CI's `checks` job also runs `node --check` on every script. Three CI jobs are not in `npm run check`: `secrets` (gitleaks over the full git history), `workflows` (zizmor) and `pages` (`page build` then `page check`, which needs Chrome or Edge, or `PDZ_CHROME`).

Node 22 or later. No packages: scripts use Node's built-in modules only (decision 0003).

## Where things are

| What | Where |
|---|---|
| Skills | `skills/<name>/SKILL.md`, details in `references/`, files to copy in `assets/` |
| Which skill owns which action | `skills/actions.json` and each skill's `metadata.owns` |
| Shared scripts | `scripts/<command>.mjs`, helpers in `scripts/lib/` |
| Agent definitions | `agents/`, thin: each points at a skill |
| Tests | `tests/<command>.test.mjs` |
| Why we chose something | `docs/decisions/`; choices made for the owner in `docs/decisions/log.md` |
| What we build | `docs/specs/` |
| How and when | `plans/vX.Y.Z/` |
| How it fits together | `docs/architecture/` |
| Guides to this repo and its dependencies | none yet: `docs/guides/` is created with the first guide |
| What each release gave | `docs/releases/` and `CHANGELOG.md` |

## Rules

- Read the spec and the plan of the current release before changing anything.
- A rule with a yes or no answer belongs in a script with a test, not in skill prose (decision 0002).
- One action has one owner skill. Change `skills/actions.json` and the owner table in spec 0001 together.
- A skill's description says when to use it and what it is not for. It never lists its steps.
- `SKILL.md` stays under 300 lines; move detail to `references/`.
- Every script change comes with a test of what it must refuse.
- Comments explain why, never what.
- Commits follow Conventional Commits; the `commit-msg` hook checks them. No tool attribution.
- Work goes through pull requests. Merge only when `node scripts/pdz.mjs merge-gate --pr <n>` says ready.

## Never commit

- Secrets, tokens or keys.
- Personal names, email addresses, home folders, drive paths.
- Links to private chats, or names of private projects, bots or machines.

Personal values belong in `~/.pdz/settings.json`, which never enters a repo. `private-check` runs on every commit and in CI.
