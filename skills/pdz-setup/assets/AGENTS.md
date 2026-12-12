# Working in <repo name>

<One sentence: what this repo is.>

## Commands

| Task | Command |
|---|---|
| Set up | `<one command>` |
| Run | `<command>` |
| Check everything | `<one command that runs what CI runs>` |
| One test | `<command>` |

## Where things are

| What | Where |
|---|---|
| Source | `<folders>` |
| Tests | `<folders>` and the test map `docs/architecture/tests.md` |
| Why we chose something | `docs/decisions/` |
| What we build | `docs/specs/` |
| How and when | `plans/vX.Y.Z/` |
| How it fits together | `docs/architecture/` |

## Rules

- Read the spec and plan of the current release before changing behaviour.
- Follow the accepted decisions. To change one, write a new decision.
- Every change comes with tests; a bug fix with a test that failed before it.
- Comments explain why, never what.
- Conventional Commits. Work goes through pull requests; merge only when the merge gate says ready.
- <Repo-specific rules: style, boundaries between parts, things never to touch.>

## Never commit

Secrets, `.env` files, keys, personal data, home folder paths.
