# CI recipes

Copy what the repo needs and adapt the commands. Every `uses:` is pinned to a commit. Find a tag's commit with:

```sh
gh api repos/<owner>/<action>/commits/<tag> -q .sha
```

Write the commit followed by `# <tag>`.

## Contents

- [Frame](#frame)
- [Gate](#gate)
- [Tests by language](#tests-by-language)
- [Browser tests with shards](#browser-tests-with-shards)
- [Safety](#safety)
- [Time limits](#time-limits)
- [What not to do](#what-not-to-do)

## Frame

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
  merge_group:
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

One workflow holds every job, so the gate can wait for all of them.

- No `paths:` filter on `pull_request`: a job skipped that way stays "pending" and blocks the merge.
- To skip work when nothing relevant changed, check inside the job instead, and say why in `skippable` in `.pdz/config.json`.

## Gate

```yaml
  gate:
    if: always()
    needs: [backend, frontend, e2e, secrets, dependencies, workflows]
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - env:
          RESULTS: ${{ join(needs.*.result, ' ') }}
        run: for r in $RESULTS; do [ "$r" = success ] || [ "$r" = skipped ] || exit 1; done
```

- The branch rule requires only `gate`.
- Keep `needs` equal to every other job. A job missing from `needs` can fail without blocking anything.
- A required job that has a skipped step and no successful real step outside setup, checkout, install, post and complete steps blocks the merge gate, which names the skipped steps. A matrix job passes when one real step succeeded on another axis. When a job is meant to skip all its work, list its job name in `stepsMayAllSkip` in `.pdz/config.json`.

## Tests by language

### Node (pnpm)

```yaml
  frontend:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@<sha> # v7
        with: { persist-credentials: false }
      - uses: pnpm/action-setup@<sha> # v6
      - uses: actions/setup-node@<sha> # v7
        with: { node-version-file: .node-version, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint && pnpm typecheck && pnpm test -- --run
```

### Python (uv)

```yaml
  backend:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@<sha> # v7
        with: { persist-credentials: false }
      - uses: astral-sh/setup-uv@<sha>
        with: { enable-cache: true }
      - run: uv sync --locked
      - run: uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest -q
```

### Go

- `go vet ./...`
- `go test -race ./...`
- `govulncheck ./...`

### Rust

- `cargo fmt --check`
- `cargo clippy -- -D warnings`
- `cargo test`

## Browser tests with shards

Split a suite into shards only when it takes over 5 minutes, because each shard repeats the setup.

```yaml
  e2e:
    strategy:
      fail-fast: false
      matrix:
        shard: [1, 2, 3]
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      # checkout, install, build as above
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm exec playwright test --shard=${{ matrix.shard }}/3 --reporter=blob
      - uses: actions/upload-artifact@<sha> # v7
        if: ${{ !cancelled() }}
        with: { name: blob-${{ matrix.shard }}, path: blob-report, retention-days: 3 }
```

Join the shards in a follow-up job with `playwright merge-reports`.

- Turn on `failOnFlakyTests` in CI: a test that passes only on a retry fails the run.
- Pytest shards: `pytest-split`.
- Vitest shards: `--shard=i/n`.

Expected errors: when a test causes an error on purpose, have the test print `expected, a test causes this on purpose` next to it. The merge gate excuses only lines marked that way. Any other error in a log blocks the merge.

## Safety

| Job | Public repo | Private repo |
|---|---|---|
| Secret scan | `gitleaks/gitleaks-action` with `fetch-depth: 0`, plus GitHub secret scanning | gitleaks |
| Dependency scan | `actions/dependency-review-action` on pull requests, plus Dependabot | `google/osv-scanner-action`, plus Dependabot |
| Code scan | `github/codeql-action` | CodeQL needs a paid plan: use Semgrep or the language's linter rules |
| Workflow scan | `uvx zizmor .github/workflows` | same |

Turn on Dependabot for every ecosystem in the repo, plus `github-actions`, weekly, with grouped updates.

## Time limits

| Step | Limit |
|---|---|
| Pre-commit hook | 10 s |
| Pre-push hook | 60 s |
| Pull request CI | 5 min, 10 at most |
| Main CI | 10 min, 20 at most |

When CI is over its limit, in order:
1. cache dependencies;
2. run independent jobs in parallel;
3. shard the slowest suite;
4. move rare checks (full browser list, long fuzzing) to a nightly run.

## What not to do

- `pull_request_target` with a checkout of the pull request's code. It runs untrusted code with secrets.
- `${{ github.event.* }}` inside `run:`. Pass it through `env:` instead.
- `continue-on-error: true` on a check that matters.
- Unpinned actions (`@main`, `@v3`).
